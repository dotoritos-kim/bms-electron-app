/**
 * Grid snap as a user feels it: clicks anywhere between grid lines must land
 * on a line, the hover preview must show which line (snap lock line), Shift
 * must place freely, and a Shift released while the window was unfocused must
 * not leave snapping silently off.
 *
 * Fixture test-snap-grid.bms: 7K, empty, measure #001 is 3/4 (#00102:0.75),
 * default grid 16 divisions per measure.
 */
import { test, expect } from './electron-app';
import type { Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const FIXTURES = resolve(__dirname, 'fixtures');
const CHART = resolve(FIXTURES, 'test-snap-grid.bms');
const DIVISIONS = 16;

async function openSnapChart(window: Page, name = 'test-snap-grid.bms') {
  await window.evaluate(([p, n, d]) => { (window as any).__DEV_OPEN_FILE__(p, n, d); }, [resolve(FIXTURES, name), name, FIXTURES]);
  await window.evaluate(() => { (window as any).__DEV_NAVIGATE__('editor'); });
  // The file load lands late and would wipe early edits
  await window.waitForTimeout(7000);
  await window.keyboard.press('a'); // add-note tool
  await window.waitForTimeout(300);
  laneCenters = await detectLaneCenters(window);
}

/**
 * Screen x (CSS, page coords) of every lane, read from the canvas: lanes have
 * alternating backgrounds, so colour steps along a row mark their edges. The
 * layout scales with the window, so fixed pixel offsets break on other
 * screens (CI).
 */
let laneCenters: { x: number; width: number }[] = [];
async function detectLaneCenters(window: Page) {
  const box = await canvasBox(window);
  const png = (await window.locator('canvas').first().screenshot()).toString('base64');
  const best = await window.evaluate(async ({ data, cssW }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const scale = img.width / cssW;
    const { data: px } = ctx.getImageData(0, 0, c.width, c.height);
    const segmentsAt = (y: number) => {
      const col = (x: number) => { const i = (y * c.width + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
      const edges = [0];
      for (let x = 1; x < c.width; x++) {
        const a = col(x - 1), b = col(x);
        if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 10) edges.push(x);
      }
      edges.push(c.width);
      const segs: { x0: number; x1: number; rgb: number[] }[] = [];
      for (let i = 0; i + 1 < edges.length; i++) {
        const x0 = edges[i], x1 = edges[i + 1];
        if ((x1 - x0) / scale < 15) continue; // lane borders, grid noise
        segs.push({ x0, x1, rgb: col(Math.floor((x0 + x1) / 2)) });
      }
      // drop the empty background left/right of the lanes
      return segs
        .filter((sg) => !(sg.rgb[0] < 16 && sg.rgb[1] < 16 && sg.rgb[2] < 32))
        .map((sg) => ({ x: (sg.x0 + sg.x1) / 2 / scale, width: (sg.x1 - sg.x0) / scale }));
    };
    let res: { x: number; width: number }[] = [];
    for (const f of [0.52, 0.55, 0.58, 0.61]) {
      const r = segmentsAt(Math.floor(c.height * f));
      if (r.length > res.length) res = r;
    }
    return res;
  }, { data: png, cssW: box.width });
  // 7K: scratch, keys 1-7, then free zone / BGM lanes
  expect(best.length, `lanes found: ${JSON.stringify(best)}`).toBeGreaterThanOrEqual(8);
  return best.map((l) => ({ x: box.x + l.x, width: l.width }));
}

async function canvasBox(window: Page) {
  const box = await window.locator('canvas').first().boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

/** CSS x of the centre of key lane k (1..7); lane 0 is the scratch. */
function keyLaneX(_box: { x: number; width: number }, k: number) {
  return laneCenters[k].x;
}
const keyLaneWidth = (k: number) => laneCenters[k].width;

/** Deterministic pseudo-random in [0,1) */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

interface Band { bottom: number; top: number }

/**
 * Points spread over measures #000-#002, one per band in each lane, never
 * within 3 grid steps of each other in a lane. Default bands: the lower and
 * upper half of the canvas between the judgment line and 30% from the top.
 */
function scatterPoints(box: { x: number; y: number; width: number; height: number }, seed: number, bands?: [Band, Band]) {
  const r = rng(seed);
  const pts: { x: number; y: number }[] = [];
  // Beat 0 sits on the judgment line, 20% (JUDGMENT_LINE_RATIO) up from the bottom edge
  const bottom = box.y + box.height * 0.8 - 8;
  const top = box.y + box.height * 0.3;
  const mid = (bottom + top) / 2;
  const [lower, upper] = bands ?? [{ bottom, top: mid }, { bottom: mid, top }];
  for (let k = 1; k <= 7; k++) {
    for (const band of [lower, upper]) {
      const y = band.bottom - (0.1 + 0.8 * r()) * (band.bottom - band.top);
      pts.push({ x: keyLaneX(box, k) + (r() - 0.5) * keyLaneWidth(k) * 0.5, y });
    }
  }
  return pts;
}

interface SavedNote { measure: number; channel: string; index: number; length: number }

/** Playable notes in the saved file (1P/2P visible and LN channels). */
function savedNotes(): SavedNote[] {
  const notes: SavedNote[] = [];
  for (const line of readFileSync(CHART, 'utf8').split(/\r?\n/)) {
    const m = /^#(\d{3})([1256][1-9]):([0-9A-Za-z]+)\s*$/.exec(line);
    if (!m) continue;
    const pairs = m[3].match(/../g) ?? [];
    pairs.forEach((p, index) => {
      if (p !== '00') notes.push({ measure: +m[1], channel: m[2], index, length: pairs.length });
    });
  }
  return notes;
}

const onGrid = (n: SavedNote) => (n.index * DIVISIONS) % n.length === 0;

async function save(window: Page) {
  await window.keyboard.press('Control+s');
  await window.waitForTimeout(1500);
}

/**
 * Row (CSS y) of the snap lock line in key lane k: the near-white horizontal
 * line, found in a screenshot. null when it is not drawn.
 */
async function lockLineY(window: Page, k: number, expectLine = true): Promise<number | null> {
  // The canvas redraws on the next frame; retry until it shows what we expect
  let y: number | null = null;
  for (let i = 0; i < 10; i++) {
    y = await lockLineYOnce(window, k);
    if ((y !== null) === expectLine) return y;
    await window.waitForTimeout(150);
  }
  return y;
}

async function lockLineYOnce(window: Page, k: number): Promise<number | null> {
  const box = await canvasBox(window);
  const png = (await window.locator('canvas').first().screenshot()).toString('base64');
  const half = keyLaneWidth(k) * 0.35;
  const x0 = keyLaneX(box, k) - box.x - half, x1 = keyLaneX(box, k) - box.x + half;
  const row = await window.evaluate(async ({ data, x0, x1, cssW }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const scale = img.width / cssW;
    const { data: px } = ctx.getImageData(0, 0, c.width, c.height);
    const xa = Math.floor(x0 * scale), xb = Math.floor(x1 * scale);
    // rows where (almost) the whole sampled width is near-white
    const rows: number[] = [];
    for (let y = 0; y < c.height; y++) {
      let n = 0;
      for (let x = xa; x < xb; x++) {
        const i = (y * c.width + x) * 4;
        if (px[i] > 180 && px[i + 1] > 180 && px[i + 2] > 180) n++;
      }
      if (n >= (xb - xa) * 0.8) rows.push(y);
    }
    if (!rows.length) return null;
    // centre of the line
    return (rows[0] + rows[rows.length - 1]) / 2 / scale;
  }, { data: png, x0, x1, cssW: box.width });
  return row === null ? null : box.y + row;
}

/**
 * Top and bottom (CSS y) of the note drawn in key lane k closest to `nearY`,
 * found in a screenshot: rows bright across lane k but not across lane
 * `emptyK` (an empty lane). Measure and beat lines cross every lane, so they
 * are bright in both. The mouse is moved off the lanes first so no hover
 * preview or lock line is drawn. null when no note is found within 40px.
 */
async function noteSpanY(window: Page, k: number, emptyK: number, nearY: number): Promise<{ top: number; bottom: number } | null> {
  const box = await canvasBox(window);
  await window.mouse.move(box.x + 2, box.y + 2);
  await window.waitForTimeout(150);
  const png = (await window.locator('canvas').first().screenshot()).toString('base64');
  const span = (lane: number) => {
    const half = keyLaneWidth(lane) * 0.35;
    return { x0: keyLaneX(box, lane) - box.x - half, x1: keyLaneX(box, lane) - box.x + half };
  };
  const runs = await window.evaluate(async ({ data, a, b, cssW }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const scale = img.width / cssW;
    const { data: px } = ctx.getImageData(0, 0, c.width, c.height);
    const bright = (y: number, s: { x0: number; x1: number }) => {
      const xa = Math.floor(s.x0 * scale), xb = Math.floor(s.x1 * scale);
      let n = 0;
      for (let x = xa; x < xb; x++) {
        const i = (y * c.width + x) * 4;
        if (px[i] + px[i + 1] + px[i + 2] > 300) n++;
      }
      return n >= (xb - xa) * 0.8;
    };
    const out: { top: number; bottom: number }[] = [];
    let start = -1;
    for (let y = 0; y <= c.height; y++) {
      const on = y < c.height && bright(y, a) && !bright(y, b);
      if (on && start < 0) start = y;
      if (!on && start >= 0) { out.push({ top: start / scale, bottom: y / scale }); start = -1; }
    }
    return out;
  }, { data: png, a: span(k), b: span(emptyK), cssW: box.width });
  let best: { top: number; bottom: number } | null = null;
  for (const r of runs) {
    const run = { top: box.y + r.top, bottom: box.y + r.bottom };
    const dist = Math.abs((run.top + run.bottom) / 2 - nearY);
    if (dist <= 40 && (!best || dist < Math.abs((best.top + best.bottom) / 2 - nearY))) best = run;
  }
  return best;
}

test.describe('Editor grid snap', () => {
  test('lanes are found and clicks snap in a small window too', async ({ electronApp, window }) => {
    await electronApp.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0];
      w.unmaximize();
      w.setSize(1100, 760);
    });
    await window.waitForTimeout(500);
    await openSnapChart(window);
    const box = await canvasBox(window);
    const pts = scatterPoints(box, 4321);
    for (const p of pts) {
      await window.mouse.move(p.x, p.y);
      await window.mouse.click(p.x, p.y);
      await window.waitForTimeout(60);
    }
    await save(window);
    const notes = savedNotes();
    expect(notes.length).toBe(pts.length);
    expect(notes.filter((n) => !onGrid(n))).toEqual([]);
  });

  test('clicks between grid lines all land on the grid (incl. a 3/4 measure)', async ({ window }) => {
    await openSnapChart(window);
    const box = await canvasBox(window);
    // One band in measure #000 (beats 0-4) and one in the 3/4 measure #001
    // (beats 4-7), placed from the measured beat axis. Fixed fractions of the
    // canvas missed #001 when the toolbar wrapped and the canvas got short.
    const axis = await beatAxis(window, 2, 0.25);
    // (the keysound overlays at the top are pointer-events: none; stay a few px inside the canvas)
    const top1 = Math.max(axis.y(6.8), box.y + 6);
    expect(top1, 'the 3/4 measure is on screen').toBeLessThan(axis.y(4.3));
    const pts = scatterPoints(box, 1234, [
      { bottom: axis.y(0.2), top: Math.max(axis.y(3.8), box.y + 6) },
      { bottom: axis.y(4.2), top: top1 },
    ]);
    await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await window.waitForTimeout(300);
    for (const p of pts) {
      await window.mouse.click(p.x, p.y);
      await window.waitForTimeout(60);
    }
    await save(window);
    const notes = savedNotes();
    expect(notes.length).toBe(pts.length);
    expect(notes.filter((n) => !onGrid(n)), 'notes off the 1/16 grid').toEqual([]);
    expect(notes.some((n) => n.measure === 1), 'some notes in the 3/4 measure').toBe(true);
  });

  test('Shift+click places freely (off the grid)', async ({ window }) => {
    await openSnapChart(window);
    const box = await canvasBox(window);
    const pts = scatterPoints(box, 99);
    await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await window.waitForTimeout(300);
    // click({ modifiers }) does not reach the page with Shift in Electron;
    // hold the real key like a user does
    await window.keyboard.down('Shift');
    for (const p of pts) {
      await window.mouse.move(p.x, p.y);
      await window.mouse.click(p.x, p.y);
      await window.waitForTimeout(60);
    }
    await window.keyboard.up('Shift');
    await save(window);
    const notes = savedNotes();
    expect(notes.length).toBe(pts.length);
    expect(notes.filter((n) => !onGrid(n)).length).toBeGreaterThanOrEqual(pts.length / 2);
  });

  test('a Shift released while the window was unfocused does not leave snapping off', async ({ window }) => {
    await openSnapChart(window);
    const box = await canvasBox(window);
    // Shift goes down, the window loses focus, the keyup is never seen
    await window.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      window.dispatchEvent(new Event('blur'));
    });
    const pts = scatterPoints(box, 7).slice(0, 6);
    for (const p of pts) {
      await window.mouse.move(p.x, p.y);
      await window.mouse.click(p.x, p.y);
      await window.waitForTimeout(60);
    }
    await save(window);
    const notes = savedNotes();
    expect(notes.length).toBe(pts.length);
    expect(notes.filter((n) => !onGrid(n))).toEqual([]);
  });

  test('a Shift held across a lost keyup is still overridden by the real pointer state', async ({ window }) => {
    await openSnapChart(window);
    const box = await canvasBox(window);
    // keydown seen, no blur, no keyup (e.g. keyup swallowed elsewhere)
    await window.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
    });
    const pts = scatterPoints(box, 8).slice(0, 6);
    for (const p of pts) {
      await window.mouse.move(p.x, p.y);
      await window.mouse.click(p.x, p.y);
      await window.waitForTimeout(60);
    }
    await save(window);
    expect(savedNotes().filter((n) => !onGrid(n))).toEqual([]);
  });

  test('hover shows a lock line that sticks to one grid line, follows Shift without moving, and hides with snap off', async ({ window }) => {
    await openSnapChart(window);
    const box = await canvasBox(window);
    const x = keyLaneX(box, 3);
    const y0 = box.y + box.height * 0.75;
    await window.mouse.move(x, y0);
    await window.waitForTimeout(300);
    const line = await lockLineY(window, 3);
    expect(line, 'lock line drawn while hovering').not.toBeNull();
    await window.screenshot({ path: 'test-results/snap-lock-line.png' });

    // The grid step in CSS px (depends on the window size): move up 1px at a
    // time until the lock line jumps to the next grid line.
    let next: number | null = line;
    for (let dy = 1; dy <= 60 && next !== null && Math.abs(next - line!) < 1.5; dy++) {
      await window.mouse.move(x, line! - dy);
      await window.waitForTimeout(40);
      next = await lockLineY(window, 3);
    }
    expect(next).not.toBeNull();
    const step = Math.abs(line! - next!);
    expect(step).toBeGreaterThan(3);

    // within ±0.35 step of the line → the same line
    for (const off of [-0.35, -0.2, 0.2, 0.35]) {
      await window.mouse.move(x, line! + off * step);
      await window.waitForTimeout(150);
      const l = await lockLineY(window, 3);
      expect(l, `offset ${off}`).not.toBeNull();
      expect(Math.abs(l! - line!), `offset ${off}`).toBeLessThan(1.5);
    }

    // Shift without moving → free placement, no lock line; release → back
    await window.mouse.move(x, line! + 0.3 * step);
    await window.waitForTimeout(150);
    await window.keyboard.down('Shift');
    await window.waitForTimeout(200);
    expect(await lockLineY(window, 3, false), 'no lock line while Shift is held').toBeNull();
    await window.keyboard.up('Shift');
    await window.waitForTimeout(200);
    expect(await lockLineY(window, 3), 'lock line back after Shift').not.toBeNull();

    // Snap off → no lock line
    await window.getByText('스냅 켬', { exact: true }).click();
    await window.mouse.move(x, line! + 0.3 * step);
    await window.mouse.move(x, line! + 0.31 * step);
    await window.waitForTimeout(200);
    expect(await lockLineY(window, 3, false), 'no lock line with snap off').toBeNull();
  });

  test('the placed note sits on the lock line it showed', async ({ window }) => {
    await openSnapChart(window);
    const box = await canvasBox(window);
    const x = keyLaneX(box, 2);
    const y = box.y + box.height * 0.6 + 3;
    await window.mouse.move(x, y);
    await window.waitForTimeout(300);
    const line = await lockLineY(window, 2);
    expect(line).not.toBeNull();
    await window.mouse.click(x, y);
    await save(window);
    const notes = savedNotes();
    expect(notes).toHaveLength(1);
    expect(onGrid(notes[0])).toBe(true);
    // Hover the same spot again: the preview sits on the note, the lock line on the same row
    await window.mouse.move(x + 1, y);
    await window.waitForTimeout(200);
    const again = await lockLineY(window, 2);
    expect(again).not.toBeNull();
    expect(Math.abs(again! - line!)).toBeLessThan(1.5);
  });
});

/** Toolbar grid select: divisions per 4/4 measure (16 = 1/4 beat, 64 = 1/16 beat). */
async function setGrid(window: Page, divisions: number) {
  await window.locator('select').first().selectOption(String(divisions));
  await window.waitForTimeout(200);
}

/**
 * Beat ↔ screen y in key lane k, measured on the canvas: the lock line on the
 * judgment line is beat 0, and sweeping 1px at a time up to the next lock line
 * gives one grid step (`stepBeats` beats at the current grid in measure 0,
 * which is `measureBeats` beats long: refinement stays inside it, since the
 * next measure can have a different grid step).
 */
async function beatAxis(window: Page, k: number, stepBeats: number, measureBeats = 4) {
  const box = await canvasBox(window);
  const x = keyLaneX(box, k);
  // beat 0 sits on the judgment line, 20% (JUDGMENT_LINE_RATIO) up from the
  // bottom edge; below it are negative beats. First lock line moving up from there.
  const lineY = box.y + box.height * 0.8;
  let beat0Y: number | null = null;
  for (let dy = 1; dy <= 30 && beat0Y === null; dy += 2) {
    await window.mouse.move(x, lineY - dy);
    await window.waitForTimeout(60);
    beat0Y = await lockLineY(window, k);
  }
  expect(beat0Y, 'lock line at beat 0').not.toBeNull();
  // one grid step: sweep 1px at a time until the lock line jumps
  let next: number | null = beat0Y;
  for (let dy = 1; dy <= 80 && next !== null && Math.abs(next - beat0Y!) < 1.5; dy++) {
    await window.mouse.move(x, beat0Y! - dy);
    await window.waitForTimeout(30);
    next = await lockLineY(window, k);
  }
  expect(next).not.toBeNull();
  const stepPx = Math.abs(beat0Y! - next!);
  // The beat-0 lock line overlaps the judgment line, so its measured centre can
  // be off. Read a clean line two steps up and count whole steps down to the
  // grid line nearest the judgment line (beat 0).
  await window.mouse.move(x, beat0Y! - 2 * stepPx);
  await window.waitForTimeout(150);
  const clean = await lockLineY(window, k);
  expect(clean).not.toBeNull();
  const anchorY = clean!;
  let pxPerBeat = stepPx / stepBeats;
  const stepsDown = () => Math.round((lineY - anchorY) / (stepBeats * pxPerBeat));
  // Refine on lines further and further up: small errors per step would add up
  // over several beats. stepPx is read to the pixel, so on a small window (a
  // step of ~5px) it can be 20% off. The line a move snaps to is counted in
  // whole steps from where it actually is, not assumed to be the one aimed at,
  // and doubling the distance each round keeps that count right while the
  // error shrinks. The last target stays a step inside measure 0.
  const maxSteps = Math.floor((measureBeats - stepBeats) / stepBeats) - stepsDown();
  for (const steps of [...[1, 2, 4, 8].filter((s) => s < maxSteps), maxSteps]) {
    if (steps < 1) break;
    const targetY = anchorY - steps * stepBeats * pxPerBeat;
    if (targetY < box.y + 6) break; // past the top of the canvas
    await window.mouse.move(x, targetY);
    await window.waitForTimeout(150);
    const line = await lockLineY(window, k);
    if (line === null) continue;
    const n = Math.round((anchorY - line) / (stepBeats * pxPerBeat));
    if (n > 0) pxPerBeat = (anchorY - line) / (n * stepBeats);
  }
  // beat 0: the grid line nearest the judgment line, counted with the refined step
  const zeroY = anchorY + stepsDown() * stepBeats * pxPerBeat;
  return { x, y: (beat: number) => zeroY - beat * pxPerBeat, pxPerBeat, lineY };
}

/**
 * The same axis after the canvas changed size. A narrow window wraps the
 * toolbar, and switching tools (A → V) drops the note-type row, so the canvas
 * grows at the top. Beat 0 stays on the judgment line, 20% up from the bottom,
 * so every beat moves by however much that line moved.
 */
async function followJudgmentLine(window: Page, axis: Awaited<ReturnType<typeof beatAxis>>) {
  const box = await canvasBox(window);
  const shift = box.y + box.height * 0.8 - axis.lineY;
  return { ...axis, y: (beat: number) => axis.y(beat) + shift, lineY: axis.lineY + shift };
}

interface SavedLongNote { measure: number; start: number; end: number; length: number }

/** Long notes in the saved file (#LNTYPE 1 channels 5x/6x: start, end pairs). */
function savedLongNotes(path: string): SavedLongNote[] {
  const out: SavedLongNote[] = [];
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^#(\d{3})([56][1-9]):([0-9A-Za-z]+)\s*$/.exec(line);
    if (!m) continue;
    const idx = (m[3].match(/../g) ?? []).map((p, i) => (p !== '00' ? i : -1)).filter((i) => i >= 0);
    const len = m[3].length / 2;
    for (let i = 0; i + 1 < idx.length; i += 2) out.push({ measure: +m[1], start: idx[i], end: idx[i + 1], length: len });
  }
  return out;
}

test.describe('Editor grid snap — editing gestures', () => {
  test('dragging a note by its body into a 3/4 measure lands on that measure\'s grid, with a lock line while dragging', async ({ window }) => {
    await openSnapChart(window);
    let axis = await beatAxis(window, 2, 0.25); // grid 16 → 1/4 beat
    await setGrid(window, 64); // 1/16 beat: the note body spans several grid steps
    // place a note at beat 1
    await window.mouse.move(axis.x, axis.y(1));
    await window.mouse.click(axis.x, axis.y(1));
    await window.waitForTimeout(200);
    await window.keyboard.press('v');
    await window.waitForTimeout(200);
    axis = await followJudgmentLine(window, axis);
    // Press on the note's body, found on screen. Just above a short note is its
    // stretch handle (top edge + hit margin): pressing there turns it into a
    // long note instead of moving it. On CI's small window the note is ~4px
    // thick and the measured axis can be a few px off, so a fixed offset from
    // the beat line landed on that handle.
    const note = await noteSpanY(window, 2, 4, axis.y(1));
    expect(note, 'placed note visible in lane 2').not.toBeNull();
    const pressY = note!.bottom - (note!.bottom - note!.top) * 0.3;
    await window.mouse.move(axis.x, pressY);
    await window.mouse.down();
    // measure #001 is 3/4 (beats 4-7): 3/64-beat steps from beat 4
    const targetY = pressY - (4 + 10 * (3 / 64) - 1) * axis.pxPerBeat;
    await window.mouse.move(axis.x, targetY, { steps: 25 });
    await window.waitForTimeout(250);
    const dragLine = await lockLineY(window, 2);
    if (dragLine === null) {
      // Kept in test-results (uploaded by CI) to see the canvas on a small CI screen
      const box = await canvasBox(window);
      console.log('drag geometry', JSON.stringify({ box, pressY, targetY, pxPerBeat: axis.pxPerBeat, beat0: axis.y(0), lineY: axis.lineY }));
      await window.screenshot({ path: test.info().outputPath('drag-no-lock-line.png') });
    }
    expect(dragLine, 'lock line while dragging').not.toBeNull();
    await window.mouse.up();
    await window.waitForTimeout(300);
    await save(window);
    const notes = savedNotes();
    expect(notes).toHaveLength(1);
    // moved, still a short note (a long note would be on channel 5x)
    expect(notes[0].channel).toBe('12');
    expect(notes[0].measure).toBe(1);
    expect((notes[0].index * 64) % notes[0].length, `index ${notes[0].index}/${notes[0].length}`).toBe(0);
  });

  test('a long note drawn one grid step long stays one step long (1/8 beat), with a lock line on its end', async ({ window }) => {
    await openSnapChart(window);
    const axis = await beatAxis(window, 3, 0.25);
    await setGrid(window, 32); // 1/8 beat
    await window.getByText('Long Note', { exact: true }).click();
    await window.waitForTimeout(200);
    // Start on the grid line the hover lock line shows near beat 1 and release
    // one step (1/8 beat) above it. Positions snap to the nearest line, and on
    // a small window a step is ~3px, so a fixed offset from the measured axis
    // could land half a step off and draw a two-step note.
    await window.mouse.move(axis.x, axis.y(1));
    await window.waitForTimeout(150);
    const startLine = await lockLineY(window, 3);
    expect(startLine, 'lock line under the pointer').not.toBeNull();
    // not a line left over from the axis sweep further up
    expect(Math.abs(startLine! - axis.y(1)), `lock line at ${startLine}, beat 1 at ${axis.y(1)}`).toBeLessThan(0.5 * axis.pxPerBeat);
    await window.mouse.move(axis.x, startLine!);
    await window.mouse.down();
    await window.mouse.move(axis.x, startLine! - 0.125 * axis.pxPerBeat, { steps: 8 });
    await window.waitForTimeout(250);
    const lock = await lockLineY(window, 3);
    // shown on the end (its exact length is checked in the saved file below;
    // on small CI windows a beat is ~23px, too coarse to compare positions)
    expect(lock, 'lock line on the long note end').not.toBeNull();
    await window.mouse.up();
    await window.waitForTimeout(300);
    await save(window);
    const lns = savedLongNotes(CHART);
    expect(lns, readFileSync(CHART, 'utf8')).toHaveLength(1);
    const ln = lns[0];
    // one 1/32-measure step
    expect(((ln.end - ln.start) * 32) / ln.length).toBe(1);
  });

  test('a BPM change after a 3/4 measure is drawn where it is (beat 5, not beat 6)', async ({ window }) => {
    await openSnapChart(window, 'test-snap-bpm.bms');
    // measure #000 is 3/4: grid 16 → 3/16-beat steps
    const axis = await beatAxis(window, 4, 3 / 16, 3);
    const box = await canvasBox(window);
    const png = (await window.locator('canvas').first().screenshot()).toString('base64');
    const rows: number[] = await window.evaluate(async ({ data, cx, cssW }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const scale = img.width / cssW;
      const { data: px } = ctx.getImageData(0, 0, c.width, c.height);
      const X = Math.round(cx * scale);
      const out: number[] = [];
      for (let y = 0; y < c.height; y++) {
        const i = (y * c.width + X) * 4;
        // BPM marker orange (#ff6600)
        // thin line blends with the lane: orange = red clearly above green and blue
        if (px[i] > 110 && px[i] > px[i + 1] * 1.4 && px[i] > px[i + 2] * 1.6) out.push(y / scale);
      }
      return out;
    }, { data: png, cx: axis.x - box.x, cssW: box.width });
    expect(rows.length, 'BPM marker visible').toBeGreaterThan(0);
    const markerY = box.y + (rows[0] + rows[rows.length - 1]) / 2;
    const msg = `marker at ${markerY}, beat 5 at ${axis.y(5)}, beat 6 at ${axis.y(6)}`;
    // near beat 5; the old measure*4 formula drew it a whole beat later.
    // Tolerances in beats so small CI windows (~23px per beat) pass too.
    expect(Math.abs(markerY - axis.y(5)), msg).toBeLessThan(axis.pxPerBeat * 0.3);
    expect(Math.abs(markerY - axis.y(6)), msg).toBeGreaterThan(axis.pxPerBeat * 0.7);
  });
});
