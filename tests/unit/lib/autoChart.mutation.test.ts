// Precise tests for autoChart.ts so the nightly Stryker run can tell real
// behaviour apart from mutated code (exact values, boundaries, branches).
import {
  createRng,
  isKeyLane,
  generateChartFromOnsets,
  detectOnsetsFromBuffer,
  buildMarkovModel,
  suggestPattern,
} from '../../../src/renderer/lib/autoChart';
import type { AutoChartOptions } from '../../../src/renderer/lib/autoChart';

function opts(overrides: Partial<AutoChartOptions> = {}): AutoChartOptions {
  return {
    difficulty: 6,
    columnCount: 7,
    useScratch: false,
    lnRatio: 0,
    quantize: false,
    gridSnap: 16,
    bpm: 120,
    ...overrides,
  };
}

/** rng that replays a fixed list, then repeats its last value. */
function seq(values: number[]): () => number {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

function fakeBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
    getChannelData: (ch: number) => channels[ch],
  } as unknown as AudioBuffer;
}

describe('createRng', () => {
  it('matches the mulberry32 reference sequence', () => {
    const r = createRng(1);
    const got = [r(), r(), r()];
    // reference mulberry32(1)
    let a = 1;
    const ref = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    expect(got).toEqual([ref(), ref(), ref()]);
  });

  it('values stay in [0, 1) and differ between seeds', () => {
    const r = createRng(42);
    for (let i = 0; i < 500; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(createRng(1)()).not.toBe(createRng(2)());
  });

  it('seed 0 uses the fallback constant, not a stuck generator', () => {
    const r0 = createRng(0);
    const rf = createRng(0x9e3779b9);
    expect([r0(), r0()]).toEqual([rf(), rf()]);
  });
});

describe('isKeyLane', () => {
  it.each([
    ['SC', undefined, false],
    ['SC2', undefined, false],
    ['FZ', undefined, false],
    ['FZ2', '7K', false],
    ['SC', '7K', false],
    ['SC', '8K', true],
    ['SC2', '8K', false],
    ['1', undefined, true],
    ['SC3', undefined, true],
    ['xSC', undefined, true],
    ['FZ2x', undefined, true],
  ])('%s (%s) → %s', (lane, mode, expected) => {
    expect(isKeyLane(lane, mode)).toBe(expected);
  });
});

describe('detectOnsetsFromBuffer', () => {
  const SR = 1000; // hop 10, window 20, min gap 30 samples

  it('returns no onsets for silence', () => {
    expect(detectOnsetsFromBuffer(fakeBuffer([new Float32Array(500)], SR))).toEqual([]);
  });

  it('detects a step at the first window that sees it', () => {
    const d = new Float32Array(500);
    for (let i = 200; i < 500; i++) d[i] = 1;
    // window starting at 190 has energy 0.5 (> 0.01), window 180 has 0
    expect(detectOnsetsFromBuffer(fakeBuffer([d], SR))).toEqual([0.19]);
  });

  it('respects the threshold (squared)', () => {
    const d = new Float32Array(500);
    for (let i = 200; i < 500; i++) d[i] = 0.2;
    // energy rises 0.02 then 0.04: diff 0.02 > 0.01 but < 0.09
    expect(detectOnsetsFromBuffer(fakeBuffer([d], SR), 0.1)).toEqual([0.19]);
    expect(detectOnsetsFromBuffer(fakeBuffer([d], SR), 0.3)).toEqual([]);
  });

  it('enforces the 30ms minimum gap between onsets', () => {
    const d = new Float32Array(600);
    // burst A at 100, burst B 20 samples later (too close), burst C far away
    for (let i = 100; i < 120; i++) d[i] = 1;
    for (let i = 130; i < 150; i++) d[i] = 1;
    for (let i = 400; i < 420; i++) d[i] = 1;
    const onsets = detectOnsetsFromBuffer(fakeBuffer([d], SR));
    expect(onsets[0]).toBeCloseTo(0.09, 6);
    for (let k = 1; k < onsets.length; k++) {
      expect(onsets[k] - onsets[k - 1]).toBeGreaterThan(0.03);
    }
    expect(onsets.some((t) => t >= 0.38 && t <= 0.4)).toBe(true);
  });

  it('mixes every channel (hard-panned hit on channel 2 is found)', () => {
    const left = new Float32Array(500);
    const right = new Float32Array(500);
    for (let i = 200; i < 500; i++) right[i] = 1;
    // mono = 0.5 → energy 0.25, still above threshold
    expect(detectOnsetsFromBuffer(fakeBuffer([left, right], SR))).toEqual([0.19]);
  });

  it('averages channels instead of summing them', () => {
    const a = new Float32Array(500);
    const b = new Float32Array(500);
    for (let i = 200; i < 500; i++) { a[i] = 0.15; b[i] = 0.15; }
    // averaged 0.15 → energy ≤ 0.0225, diffs stay below 0.09 with threshold 0.3,
    // summed (0.3) would give 0.09 and fire on the full window
    expect(detectOnsetsFromBuffer(fakeBuffer([a, b], SR), 0.3)).toEqual([]);
  });

  it('needs strictly more than 30ms since the start (no onset at sample 0)', () => {
    const d = new Float32Array(25);
    for (let i = 0; i < 25; i++) d[i] = 1;
    // i=0 is the only window; 0 - (-30) = 30 is not > 30
    expect(detectOnsetsFromBuffer(fakeBuffer([d], SR))).toEqual([]);
  });
});

describe('generateChartFromOnsets — exact behaviour', () => {
  it('converts time to beats with bpm and offset, dropping negatives', () => {
    const notes = generateChartFromOnsets([0.25, 1, 2], 90, opts({
      difficulty: 12, audioOffsetSec: 0.5, seed: 7,
    }));
    const beats = [...new Set(notes.map((n) => n.beat))];
    expect(beats).toEqual([0.75, 2.25]);
  });

  it('keeps the beat 0 onset (b >= 0, not > 0)', () => {
    const notes = generateChartFromOnsets([0], 120, opts({ difficulty: 12, seed: 1 }));
    expect(notes[0].beat).toBe(0);
  });

  it('returns [] when keyColumnIndices are all out of range', () => {
    expect(generateChartFromOnsets([1], 120, opts({
      difficulty: 12, seed: 1, keyColumnIndices: [-1, 7, 9],
    }))).toEqual([]);
  });

  it('filters out-of-range key columns but keeps valid ones (0 and last)', () => {
    const notes = generateChartFromOnsets(
      Array.from({ length: 40 }, (_, i) => i * 0.25), 120,
      opts({ difficulty: 12, seed: 3, keyColumnIndices: [-1, 0, 6, 7] }),
    );
    const cols = new Set(notes.map((n) => n.columnIndex));
    expect([...cols].sort()).toEqual([0, 6]);
  });

  it('empty keyColumnIndices means every column', () => {
    const notes = generateChartFromOnsets(
      Array.from({ length: 80 }, (_, i) => i * 0.25), 120,
      opts({ difficulty: 12, seed: 5, columnCount: 3, keyColumnIndices: [] }),
    );
    expect(new Set(notes.map((n) => n.columnIndex))).toEqual(new Set([0, 1, 2]));
  });

  it('density: difficulty d keeps onsets only while rng < d/12*1.2', () => {
    // d=5 → 0.5; first draw per onset is the density filter (all filtering happens first)
    const rng = vi.spyOn(Math, 'random');
    const draws = [0.49, 0.5, 0.51, 0.1, /* rest */ 0.5];
    let i = 0;
    rng.mockImplementation(() => draws[Math.min(i++, draws.length - 1)]);
    const notes = generateChartFromOnsets([0.5, 1, 1.5, 2], 120, opts({ difficulty: 5 }));
    rng.mockRestore();
    expect(notes.map((n) => n.beat)).toEqual([1, 4]);
  });

  it('density is capped at 1 for difficulty 10+ and chords need difficulty > 6', () => {
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const many = Array.from({ length: 10 }, (_, i) => i * 0.5);
    expect(new Set(generateChartFromOnsets(many, 120, opts({ difficulty: 12 })).map((n) => n.beat)).size).toBe(10);
    expect(generateChartFromOnsets(many, 120, opts({ difficulty: 8 }))).toEqual([]);
    rng.mockReturnValue(0);
    // difficulty 6 → chordChance 0 → rng 0 is not < 0 → no chords
    const d6 = generateChartFromOnsets([0.5, 1], 120, opts({ difficulty: 6 }));
    expect(d6).toHaveLength(2);
    // difficulty 7 → chordChance > 0 → rng 0 adds a chord note per onset
    const d7 = generateChartFromOnsets([0.5, 1], 120, opts({ difficulty: 7 }));
    expect(d7).toHaveLength(4);
    rng.mockRestore();
  });

  it('chord notes never share the main note column and are not long notes', () => {
    const notes = generateChartFromOnsets(
      Array.from({ length: 30 }, (_, i) => i * 0.5), 120,
      opts({ difficulty: 12, seed: 11 }),
    );
    const byBeat = new Map<number, number[]>();
    for (const n of notes) byBeat.set(n.beat, [...(byBeat.get(n.beat) ?? []), n.columnIndex]);
    let chords = 0;
    for (const cols of byBeat.values()) {
      expect(new Set(cols).size).toBe(cols.length);
      if (cols.length > 1) chords++;
    }
    expect(chords).toBeGreaterThan(0);
  });

  it('a single-column chart never adds chords', () => {
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0);
    const notes = generateChartFromOnsets([0.5, 1], 120, opts({ difficulty: 12, columnCount: 1 }));
    rng.mockRestore();
    expect(notes.map((n) => n.columnIndex)).toEqual([0, 0]);
  });

  it('first pick starts from the middle key column', () => {
    // pickColumn with prevCol=middle: rng 0 → first candidate whose weight > 0
    // Using one onset and two columns [0,1] the middle is index 1 → column 1;
    // jack penalty makes column 0 heavier; rng just below col0 share picks 0.
    const rng = vi.spyOn(Math, 'random');
    // density 0, LN check 0.9 (no LN, lnRatio 0 anyway), pick 0.99, chord 0.99
    rng.mockImplementationOnce(() => 0).mockImplementationOnce(() => 0.99)
      .mockImplementation(() => 0.99);
    const notes = generateChartFromOnsets([0.5], 120, opts({ difficulty: 12, columnCount: 2 }));
    rng.mockRestore();
    // weights from prev=1: col0 = 1*1.2*1 = 1.2, col1 = 0.3*0.3 = 0.09 → 0.99*1.29 > 1.2 → col1
    expect(notes[0].columnIndex).toBe(1);
  });

  it('pickColumn weighting: low difficulty strongly avoids jacks', () => {
    const rng = vi.spyOn(Math, 'random');
    // prev=1 (middle of [0,1]); weights col0 1.2, col1 0.05*0.3=0.015 → total 1.215
    // r = 0.989 * 1.215 = 1.2016 > 1.2 → col1; 0.98 → col0
    rng.mockImplementationOnce(() => 0).mockImplementationOnce(() => 0.989)
      .mockImplementation(() => 0.99);
    const a = generateChartFromOnsets([0.5], 120, opts({ difficulty: 6, columnCount: 2 }));
    rng.mockImplementationOnce(() => 0).mockImplementationOnce(() => 0.98)
      .mockImplementation(() => 0.99);
    const b = generateChartFromOnsets([0.5], 120, opts({ difficulty: 6, columnCount: 2 }));
    rng.mockRestore();
    expect(a[0].columnIndex).toBe(1);
    expect(b[0].columnIndex).toBe(0);
  });

  it('pickColumn weighting: movement bonus grows with distance', () => {
    const rng = vi.spyOn(Math, 'random');
    // columns [0,1,2], prev = 1. weights: c0 1.2, c1 0.015 (d=6), c2 1.2 → total 2.415
    // r = 0.5 * 2.415 = 1.2075 → past c0 (1.2), into c1 (1.215) → col 1
    rng.mockImplementationOnce(() => 0).mockImplementationOnce(() => 0.5)
      .mockImplementation(() => 0.99);
    const n = generateChartFromOnsets([0.5], 120, opts({ difficulty: 6, columnCount: 3 }));
    rng.mockRestore();
    expect(n[0].columnIndex).toBe(1);
  });

  it('usage balance shifts picks toward less used columns', () => {
    const notes = generateChartFromOnsets(
      Array.from({ length: 400 }, (_, i) => i * 0.125), 120,
      opts({ difficulty: 10, seed: 99 }),
    );
    const usage = new Array(7).fill(0);
    for (const n of notes) usage[n.columnIndex]++;
    const max = Math.max(...usage);
    const min = Math.min(...usage);
    expect(min).toBeGreaterThan(0);
    expect(max / min).toBeLessThan(2);
  });

  it('scratch: chance grows with difficulty and is capped at 25%', () => {
    const count = (difficulty: number) => {
      const notes = generateChartFromOnsets(
        Array.from({ length: 2000 }, (_, i) => i * 0.1), 120,
        opts({ difficulty, seed: 4, useScratch: true, scratchColumnIndex: 7, columnCount: 8,
          keyColumnIndices: [0, 1, 2, 3, 4, 5, 6] }),
      );
      const total = new Set(notes.map((n) => n.beat)).size;
      return notes.filter((n) => n.columnIndex === 7).length / total;
    };
    const low = count(10); // 0.05 + 0.12 = 0.17
    const high = count(12); // 0.194
    expect(low).toBeGreaterThan(0.12);
    expect(low).toBeLessThan(0.22);
    expect(high).toBeGreaterThan(low - 0.02);
    expect(high).toBeLessThan(0.26);
  });

  it('scratch is skipped when useScratch is off or index is negative', () => {
    const base = { difficulty: 12, seed: 4, columnCount: 8, keyColumnIndices: [0, 1, 2, 3, 4, 5, 6] };
    const onsets = Array.from({ length: 200 }, (_, i) => i * 0.1);
    expect(generateChartFromOnsets(onsets, 120, opts({ ...base, useScratch: false, scratchColumnIndex: 7 }))
      .some((n) => n.columnIndex === 7)).toBe(false);
    expect(generateChartFromOnsets(onsets, 120, opts({ ...base, useScratch: true, scratchColumnIndex: -1 }))
      .some((n) => n.columnIndex < 0)).toBe(false);
    expect(generateChartFromOnsets(onsets, 120, opts({ ...base, useScratch: true, scratchColumnIndex: 0, keyColumnIndices: [1, 2, 3] }))
      .some((n) => n.columnIndex === 0)).toBe(true);
  });

  it('scratch note uses the first draw after density and is a plain note', () => {
    const rng = vi.spyOn(Math, 'random');
    rng.mockImplementationOnce(() => 0).mockImplementationOnce(() => 0)
      .mockImplementation(() => 0.99);
    const n = generateChartFromOnsets([0.5], 120, opts({
      difficulty: 12, useScratch: true, scratchColumnIndex: 7, columnCount: 8, lnRatio: 1,
      keyColumnIndices: [0, 1, 2, 3, 4, 5, 6],
    }));
    rng.mockRestore();
    expect(n).toEqual([{ beat: 1, columnIndex: 7, noteType: 'playable' }]);
  });

  it('long notes last 1-3 grid steps (16th grid = 0.25 beat)', () => {
    const rng = vi.spyOn(Math, 'random');
    // density, pick, LN?, LN length draw, chord
    const run = (lenDraw: number) => {
      rng.mockReset();
      const d = [0, 0.5, 0, lenDraw, 0.99];
      let i = 0;
      rng.mockImplementation(() => d[Math.min(i++, d.length - 1)]);
      return generateChartFromOnsets([0.5], 120, opts({ lnRatio: 0.5, columnCount: 1 }))[0];
    };
    expect(run(0).endBeat).toBe(1.25);
    expect(run(0.4).endBeat).toBe(1.5);
    expect(run(0.99).endBeat).toBe(1.75);
    rng.mockRestore();
  });

  it('lnRatio boundary: rng equal to lnRatio is not a long note', () => {
    const rng = vi.spyOn(Math, 'random');
    const d = [0, 0.5, 0.5, 0, 0.99];
    let i = 0;
    rng.mockImplementation(() => d[Math.min(i++, d.length - 1)]);
    const n = generateChartFromOnsets([0.5], 120, opts({ lnRatio: 0.5, columnCount: 1 }));
    rng.mockRestore();
    expect(n[0].endBeat).toBeUndefined();
  });

  it('notes inside a hold are skipped when every column is busy', () => {
    const rng = vi.spyOn(Math, 'random');
    // onset 1: density, pick, LN yes, len 3 steps (→ 1.75), chord no
    // onset 2 at beat 1.5: density pass, then nothing free
    const d = [0, 0, 0.5, 0, 0.99, 0, 0.99];
    let i = 0;
    rng.mockImplementation(() => d[Math.min(i++, d.length - 1)]);
    const n = generateChartFromOnsets([0.5, 0.75, 1], 120, opts({ lnRatio: 0.9, columnCount: 1 }));
    rng.mockRestore();
    // filtering draws happen first: 0,0,0.5 → only onsets at 0.5 and 0.75 survive? 0.5 > 0.6? no:
    // difficulty 6 density = 0.6, so draws 0, 0, 0.5 keep all three onsets (beats 1, 1.5, 2)
    expect(n[0].beat).toBe(1);
    expect(n.every((x) => x.beat === 1 || x.beat >= (n[0].endBeat ?? 1))).toBe(true);
  });

  it('a hold ending exactly on the next onset frees the column (busyUntil <= beat)', () => {
    const rng = vi.spyOn(Math, 'random');
    // filter: 0,0 ; onset1: pick 0, LN 0 (yes), len 0 (1 step → 1.25), chord .99 ; onset2: pick, LN .99, chord .99
    const d = [0, 0, 0, 0, 0, 0.99, 0, 0.99, 0.99];
    let i = 0;
    rng.mockImplementation(() => d[Math.min(i++, d.length - 1)]);
    const n = generateChartFromOnsets([0.5, 0.625], 120, opts({ lnRatio: 0.5, columnCount: 1 }));
    rng.mockRestore();
    expect(n.map((x) => x.beat)).toEqual([1, 1.25]);
    // the hold had to be dropped (no grid step before the next note)
    expect(n[0].endBeat).toBeUndefined();
  });

  it('LN is shortened to one step before the next note in its column', () => {
    const rng = vi.spyOn(Math, 'random');
    // onset A at beat 1 (LN 3 steps → 1.75) on column 0 of 2; onset B at 2.0 col 0.
    // Use keyColumnIndices so col 0 is the only key column; B lands after the hold.
    const d = [0, 0, 0, 0, 0.99, 0.99, 0, 0.99, 0.99];
    let i = 0;
    rng.mockImplementation(() => d[Math.min(i++, d.length - 1)]);
    const n = generateChartFromOnsets([0.5, 0.875], 120, opts({ lnRatio: 0.5, columnCount: 1 }));
    rng.mockRestore();
    // B at 1.75 equals hold end 1.75 → capped to 1.5
    expect(n.map((x) => x.beat)).toEqual([1, 1.75]);
    expect(n[0].endBeat).toBe(1.5);
  });

  it('notes come back sorted by beat then column', () => {
    const notes = generateChartFromOnsets(
      Array.from({ length: 50 }, (_, i) => i * 0.3), 120,
      opts({ difficulty: 12, seed: 21, lnRatio: 0.3 }),
    );
    for (let i = 1; i < notes.length; i++) {
      const a = notes[i - 1];
      const b = notes[i];
      expect(a.beat < b.beat || (a.beat === b.beat && a.columnIndex < b.columnIndex)).toBe(true);
    }
  });

  it('quantize snaps to the grid and dedupes after snapping', () => {
    const notes = generateChartFromOnsets([0.26, 0.27, 0.51], 120, opts({
      difficulty: 12, seed: 2, quantize: true, gridSnap: 4,
    }));
    // beats 0.52 / 0.54 / 1.02 → 1 / 1 / 1 on quarter grid → one onset
    expect([...new Set(notes.map((n) => n.beat))]).toEqual([1]);
  });

  it('quantize keeps beats sorted ascending', () => {
    const notes = generateChartFromOnsets([2, 0.5, 1], 120, opts({
      difficulty: 12, seed: 2, quantize: true, gridSnap: 4,
    }));
    expect([...new Set(notes.map((n) => n.beat))]).toEqual([1, 2, 4]);
  });

  it('is fully deterministic for a seed (golden)', () => {
    const notes = generateChartFromOnsets(
      [0.1, 0.35, 0.6, 0.85, 1.1, 1.35, 1.6, 1.85], 150,
      opts({ difficulty: 9, seed: 12345, lnRatio: 0.4, quantize: true, gridSnap: 8,
        useScratch: true, scratchColumnIndex: 0, columnCount: 8, keyColumnIndices: [1, 2, 3, 4, 5, 6, 7] }),
    );
    expect(notes).toMatchInlineSnapshot(`
      [
        {
          "beat": 1,
          "columnIndex": 7,
          "endBeat": undefined,
          "noteType": "playable",
        },
        {
          "beat": 1.5,
          "columnIndex": 3,
          "noteType": "playable",
        },
        {
          "beat": 1.5,
          "columnIndex": 6,
          "endBeat": undefined,
          "noteType": "playable",
        },
        {
          "beat": 2,
          "columnIndex": 5,
          "endBeat": undefined,
          "noteType": "playable",
        },
        {
          "beat": 3,
          "columnIndex": 6,
          "endBeat": undefined,
          "noteType": "playable",
        },
        {
          "beat": 3.5,
          "columnIndex": 0,
          "noteType": "playable",
        },
        {
          "beat": 4,
          "columnIndex": 1,
          "endBeat": undefined,
          "noteType": "playable",
        },
        {
          "beat": 4,
          "columnIndex": 4,
          "noteType": "playable",
        },
        {
          "beat": 4.5,
          "columnIndex": 0,
          "noteType": "playable",
        },
      ]
    `);
  });
});

describe('buildMarkovModel — exact keys', () => {
  it('sorts by beat, rounds deltas, floors chords to 1, caps at 8', () => {
    const model = buildMarkovModel([
      { beat: 1, columnIndex: 2 },
      { beat: 0, columnIndex: 1 },
      { beat: 1, columnIndex: 3 },
      { beat: 1.6, columnIndex: 4 },
      { beat: 10, columnIndex: 5 },
    ], 7, 0.25);
    expect(model).toEqual(new Map([
      ['1', new Map([['2_4', 1]])],
      ['2', new Map([['3_1', 1]])],
      ['3', new Map([['4_2', 1]])],
      ['4', new Map([['5_8', 1]])],
    ]));
  });

  it('rounds half-steps up and keeps delta 8 uncapped', () => {
    const model = buildMarkovModel([
      { beat: 0, columnIndex: 0 },
      { beat: 0.375, columnIndex: 1 },
      { beat: 2.375, columnIndex: 0 },
    ], 2, 0.25);
    expect(model.get('0')).toEqual(new Map([['1_2', 1]]));
    expect(model.get('1')).toEqual(new Map([['0_8', 1]]));
  });
});

describe('suggestPattern — exact selection', () => {
  const model = new Map([
    ['0', new Map([['1_1', 1], ['2_2', 3]])],
    ['1', new Map([['0_3', 1]])],
  ]);

  it('weighted pick: boundary r == weight picks that entry', () => {
    // total 4; r = 0.25*4 = 1 → first entry exactly
    expect(suggestPattern(model, 0, 0, 3, 1, 0.5, seq([0.25]))[0])
      .toEqual({ beat: 0.5, columnIndex: 1, noteType: 'playable' });
    // r = 0.26*4 = 1.04 → second entry
    expect(suggestPattern(model, 0, 0, 3, 1, 0.5, seq([0.26]))[0])
      .toEqual({ beat: 1, columnIndex: 2, noteType: 'playable' });
  });

  it('follows the chain and accumulates beats', () => {
    const out = suggestPattern(model, 4, 0, 3, 3, 0.5, seq([0, 0, 0.9]));
    expect(out.map((n) => [n.beat, n.columnIndex])).toEqual([
      [4.5, 1], [6, 0], [7, 2],
    ]);
  });

  it('fallback picks floor(rng*columnCount) and steps one grid', () => {
    const out = suggestPattern(new Map(), 0, 5, 4, 2, 0.25, seq([0.99, 0.3]));
    expect(out.map((n) => [n.beat, n.columnIndex])).toEqual([[0.25, 3], [0.5, 1]]);
  });

  it('empty transition map for a column falls back too', () => {
    const m = new Map([['0', new Map<string, number>()]]);
    const out = suggestPattern(m, 0, 0, 4, 1, 1, seq([0.5]));
    expect(out).toEqual([{ beat: 1, columnIndex: 2, noteType: 'playable' }]);
  });

  it('wraps column with modulo and clamps delta 0 to one step', () => {
    const m = new Map([['0', new Map([['5_0', 1]])]]);
    const out = suggestPattern(m, 0, 0, 3, 1, 1, seq([0.5]));
    expect(out).toEqual([{ beat: 1, columnIndex: 2, noteType: 'playable' }]);
  });

  it('noteCount 0 returns []', () => {
    expect(suggestPattern(model, 0, 0, 3, 0, 1)).toEqual([]);
  });
});
