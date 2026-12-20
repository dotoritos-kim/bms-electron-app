/**
 * Keysound placement check: compares the keysound objects of a base BMS (usually the
 * "BLANK" file with every sound on BGM) against the chart being edited, the way
 * external diff checkers do. Lanes do not matter — a sound moved from BGM onto a
 * note is still in place — only the position and the sound itself.
 *
 * Also reports the finest in-measure resolution used: anything finer than 1/192
 * shifts when opened in BMSE.
 */
import { BMSParser } from '@rhythm-archive/bms-core';

export interface KeysoundObject {
  /** Measure number + fraction, e.g. 6.5625 */
  pos: number;
  measure: number;
  fraction: number;
  channel: string;
  /** Object id as written */
  id: string;
  /** WAV filename (empty if the id is not defined) */
  file: string;
  /** From a #BASE 62 file: the id is case-sensitive */
  base62: boolean;
}

/** soundChanged: same spot and same id (ignoring case), but the id now names another WAV file */
export type CheckStatus = 'misaligned' | 'soundChanged' | 'missing' | 'added';

export interface CheckEntry {
  status: CheckStatus;
  /** The base object (misaligned/missing) or the current object (added) */
  object: KeysoundObject;
  /** For misaligned: where the same sound sits now; for soundChanged: the object that replaced it */
  movedTo?: KeysoundObject;
}

export interface ResolutionInfo {
  /** Largest denominator needed (e.g. 192, 3840); Infinity if not a clean fraction */
  maxDivision: number;
  /** Objects whose position is not on the 1/192 grid */
  offGridCount: number;
}

export interface KeysoundCheckResult {
  baseCount: number;
  currentCount: number;
  entries: CheckEntry[];
  misaligned: number;
  soundChanged: number;
  missing: number;
  added: number;
  baseResolution: ResolutionInfo;
  currentResolution: ResolutionInfo;
  /**
   * The base looks case-folded: #BASE 62 ids exist in the current chart in both
   * cases (Bq, bq) but the base defines only upper-case ids. Tools without #BASE 62
   * support write such files, and their sound-to-id mapping cannot be trusted.
   */
  baseCaseFolded: boolean;
}

export interface KeysoundCheckOptions {
  /** Treat different #WAV ids pointing to the same file as the same sound (default true) */
  matchByFile?: boolean;
  /** How far (in measures) to look for a shifted copy before calling it missing */
  searchMeasures?: number;
}

const EPS = 1e-6;
const MAX_DIVISION = 1_000_000;

/** Channels that carry a keysound: BGM, visible/invisible and long-note lanes. Landmines (D/E) are excluded. */
function isKeysoundChannel(ch: string): boolean {
  if (ch === '01') return true;
  const c = ch[0];
  return c === '1' || c === '2' || c === '3' || c === '4' || c === '5' || c === '6';
}

function wavTable(text: string): Map<string, string> {
  const map = new Map<string, string>();
  // CR is excluded: the base file is usually CRLF, the editor text LF
  const re = /^[ \t]*#WAV([0-9A-Za-z]{2})[ \t]+([^\r\n]*[^\s])[ \t]*\r?$/gim;
  for (const m of text.matchAll(re)) map.set(m[1], m[2]);
  return map;
}

/** #BASE 62 makes ids case-sensitive (Bq and BQ are different sounds). */
export function isBase62(text: string): boolean {
  return /^[ \t]*#BASE[ \t]+62\b/im.test(text);
}

function lnObjOf(text: string): string | null {
  const m = /^[ \t]*#LNOBJ[ \t]+([0-9A-Za-z]{2})/im.exec(text);
  return m ? m[1] : null;
}

/** Smallest d such that fraction*d is an integer (within tolerance), via continued fractions. */
export function divisionOf(fraction: number): number {
  if (Math.abs(fraction - Math.round(fraction)) < EPS) return 1;
  let h0 = 0, h1 = 1, k0 = 1, k1 = 0;
  let x = fraction;
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(x);
    const h2 = a * h1 + h0;
    const k2 = a * k1 + k0;
    if (k2 > MAX_DIVISION) return Infinity;
    if (Math.abs(fraction - h2 / k2) < 1e-9) return k2;
    h0 = h1; h1 = h2; k0 = k1; k1 = k2;
    const rest = x - a;
    if (rest < 1e-12) return k2;
    x = 1 / rest;
  }
  return Infinity;
}

function resolutionOf(objects: KeysoundObject[]): ResolutionInfo {
  let maxDivision = 1;
  let offGridCount = 0;
  for (const o of objects) {
    const d = divisionOf(o.fraction);
    if (d > maxDivision) maxDivision = d;
    const slots = o.fraction * 192;
    if (Math.abs(slots - Math.round(slots)) > EPS) offGridCount++;
  }
  return { maxDivision, offGridCount };
}

/** Keysound objects of a BMS text, as the file would be read by any player. */
export function extractKeysoundObjects(text: string): KeysoundObject[] {
  const parser = new BMSParser();
  const chart = parser.compileString(text);
  const wav = wavTable(text);
  const base62 = isBase62(text);
  const wavUpper = new Map([...wav].map(([k, v]) => [k.toUpperCase(), v]));
  const lnObj = lnObjOf(text)?.toUpperCase() ?? null;
  const lnOpen = new Set<string>();
  const out: KeysoundObject[] = [];
  for (const obj of chart.objects.allSorted()) {
    const ch = obj.channel.toUpperCase();
    const id = obj.value;
    if (!isKeysoundChannel(ch) || !id || id === '00') continue;
    // #LNOBJ end markers and the end of a 5x/6x pair are not separate sounds
    if (lnObj && ch !== '01' && id.toUpperCase() === lnObj) continue;
    if (ch[0] === '5' || ch[0] === '6') {
      if (lnOpen.has(ch)) { lnOpen.delete(ch); continue; }
      lnOpen.add(ch);
    }
    out.push({
      pos: obj.measure + obj.fraction,
      measure: obj.measure,
      fraction: obj.fraction,
      channel: ch,
      id,
      file: wav.get(id) ?? (base62 ? undefined : wavUpper.get(id.toUpperCase())) ?? '',
      base62,
    });
  }
  return out;
}

export function compareKeysounds(
  baseText: string,
  currentText: string,
  options: KeysoundCheckOptions = {},
): KeysoundCheckResult {
  const matchByFile = options.matchByFile ?? true;
  const lowerIds = (t: string) => [...wavTable(t).keys()].some((k) => /[a-z]/.test(k));
  const baseCaseFolded = isBase62(currentText) && lowerIds(currentText) && !lowerIds(baseText);
  const search = options.searchMeasures ?? 1;
  const base = extractKeysoundObjects(baseText);
  const current = extractKeysoundObjects(currentText);
  const soundKey = (o: KeysoundObject) =>
    matchByFile && o.file
      ? `f:${o.file.toLowerCase().replace(/\\/g, '/')}`
      : `i:${o.base62 ? o.id : o.id.toUpperCase()}`;

  // Current objects grouped by sound, each with a "used" flag
  const bySound = new Map<string, { obj: KeysoundObject; used: boolean }[]>();
  for (const o of current) {
    const k = soundKey(o);
    let list = bySound.get(k);
    if (!list) bySound.set(k, (list = []));
    list.push({ obj: o, used: false });
  }

  // Pass 1: exact position matches
  const unmatched: KeysoundObject[] = [];
  for (const b of base) {
    const hit = bySound.get(soundKey(b))?.find((c) => !c.used && Math.abs(c.obj.pos - b.pos) < EPS);
    if (hit) hit.used = true;
    else unmatched.push(b);
  }

  // Pass 2: nearest unused copy of the same sound nearby = misaligned
  const entries: CheckEntry[] = [];
  const stillMissing: KeysoundObject[] = [];
  for (const b of unmatched) {
    let best: { obj: KeysoundObject; used: boolean } | null = null;
    for (const c of bySound.get(soundKey(b)) ?? []) {
      if (c.used) continue;
      const d = Math.abs(c.obj.pos - b.pos);
      if (d <= search && (!best || d < Math.abs(best.obj.pos - b.pos))) best = c;
    }
    if (best) {
      best.used = true;
      entries.push({ status: 'misaligned', object: b, movedTo: best.obj });
    } else {
      stillMissing.push(b);
    }
  }

  // Pass 3: something with the same id (any case) sits exactly there, but it is
  // another file — the #WAV table was renumbered or #BASE 62 case got mixed up.
  const allCurrent = [...bySound.values()].flat();
  for (const b of stillMissing) {
    const idU = b.id.toUpperCase();
    const swap = allCurrent.find((c) => !c.used && Math.abs(c.obj.pos - b.pos) < EPS && c.obj.id.toUpperCase() === idU);
    if (swap) {
      swap.used = true;
      entries.push({ status: 'soundChanged', object: b, movedTo: swap.obj });
    } else {
      entries.push({ status: 'missing', object: b });
    }
  }
  for (const list of bySound.values()) {
    for (const c of list) if (!c.used) entries.push({ status: 'added', object: c.obj });
  }
  entries.sort((a, b) => a.object.pos - b.object.pos);

  return {
    baseCount: base.length,
    currentCount: current.length,
    entries,
    misaligned: entries.filter((e) => e.status === 'misaligned').length,
    soundChanged: entries.filter((e) => e.status === 'soundChanged').length,
    missing: entries.filter((e) => e.status === 'missing').length,
    added: entries.filter((e) => e.status === 'added').length,
    baseResolution: resolutionOf(base),
    currentResolution: resolutionOf(current),
    baseCaseFolded,
  };
}
