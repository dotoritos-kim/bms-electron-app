/**
 * Precise behaviour tests for src/renderer/lib/autoChart.ts.
 *
 * generateChartFromOnsets without a seed draws from Math.random, so each test
 * scripts the exact sequence of random values it consumes:
 *   1. one draw per onset for the density filter, then per kept onset:
 *   2. scratch roll (only when a scratch lane is active and free),
 *   3. column pick, 4. long-note roll, 5. long-note length (only for LNs),
 *   6. chord roll, 7. chord column pick (only when a chord is added).
 * The script throws if more draws are made and every test checks that all
 * scripted draws were used, so an extra or a missing draw fails the test.
 *
 * Column pick weights (pickColumn): for each allowed column c with
 * dist = |c - prevCol|:
 *   jack     = dist === 0 ? (difficulty > 8 ? 0.3 : 0.05) : 1
 *   movement = dist > 0 ? 1 + 0.2 * dist : 0.3
 *   usage    = 1 / (1 + 0.1 * timesUsed)
 * and a column is taken where rng * totalWeight first drops to <= 0.
 * With 3 columns, prevCol 1 and no usage, difficulty <= 8 gives weights
 * [1.2, 0.015, 1.2] (cumulative bounds 0.49689 / 0.50311) and difficulty > 8
 * gives [1.2, 0.09, 1.2] (bounds 0.48193 / 0.51807).
 */
import {
  createRng,
  isKeyLane,
  generateChartFromOnsets,
  detectOnsetsFromBuffer,
  buildMarkovModel,
  suggestPattern,
} from '../../../src/renderer/lib/autoChart';
import type { AutoChartOptions, GeneratedNote } from '../../../src/renderer/lib/autoChart';

/** Largest value Math.random can return. */
const MAX_RANDOM = 1 - 2 ** -53;

function opts(overrides: Partial<AutoChartOptions> = {}): AutoChartOptions {
  return {
    difficulty: 6, // density 0.6, no chords
    columnCount: 3,
    useScratch: false,
    lnRatio: 0,
    quantize: false,
    gridSnap: 4, // one grid step = one beat
    bpm: 60, // one second = one beat
    ...overrides,
  };
}

function scriptRandom(values: number[]) {
  let i = 0;
  const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
    if (i >= values.length) throw new Error(`Math.random drawn more than the ${values.length} scripted times`);
    return values[i++];
  });
  return { spy, used: () => i };
}

/** Run generation with a scripted Math.random and require every draw to be used. */
function generate(onsets: number[], options: AutoChartOptions, randoms: number[]): GeneratedNote[] {
  const script = scriptRandom(randoms);
  const notes = generateChartFromOnsets(onsets, options.bpm, options);
  expect(script.used()).toBe(randoms.length);
  return notes;
}

function n(beat: number, columnIndex: number, endBeat?: number): GeneratedNote {
  return endBeat === undefined
    ? { beat, columnIndex, noteType: 'playable' }
    : { beat, columnIndex, noteType: 'playable', endBeat };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createRng (mulberry32)', () => {
  it('produces the reference mulberry32 sequence, so saved seeds keep their charts', () => {
    const r1 = createRng(1);
    expect(r1()).toBe(0.6270739405881613);
    expect(r1()).toBe(0.002735721180215478);
    expect(r1()).toBe(0.5274470399599522);
    const r42 = createRng(42);
    expect(r42()).toBe(0.6011037519201636);
    expect(r42()).toBe(0.44829055899754167);
    expect(r42()).toBe(0.8524657934904099);
  });

  it('seed 0 falls back to the golden-ratio seed instead of a degenerate state', () => {
    const zero = createRng(0);
    const golden = createRng(0x9e3779b9);
    const a = [zero(), zero(), zero()];
    expect(a).toEqual([golden(), golden(), golden()]);
    expect(a[0]).toBe(0.3588899802416563);
  });

  it('stays within [0, 1)', () => {
    const r = createRng(12345);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('a seeded generation never touches Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    const notes = generateChartFromOnsets([0, 1, 2, 3], 60, opts({ seed: 5, difficulty: 12 }));
    expect(notes.length).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('isKeyLane', () => {
  it('numbered lanes are keys', () => {
    for (const id of ['1', '2', '7', '9', '14', 'S', 'SC3', 'FZ3', 'XSC']) expect(isKeyLane(id)).toBe(true);
  });

  it('scratch and foot pedal lanes are not keys', () => {
    for (const id of ['SC', 'SC2', 'FZ', 'FZ2']) {
      expect(isKeyLane(id)).toBe(false);
      expect(isKeyLane(id, '7K')).toBe(false);
    }
  });

  it("in 8K the 'SC' lane is an ordinary key, but SC2 / FZ stay non-key", () => {
    expect(isKeyLane('SC', '8K')).toBe(true);
    expect(isKeyLane('SC2', '8K')).toBe(false);
    expect(isKeyLane('FZ', '8K')).toBe(false);
    expect(isKeyLane('1', '8K')).toBe(true);
  });

  it("'SC' is a scratch in every other mode", () => {
    for (const mode of ['5K', '7K', '10K', '14K', '9K', undefined]) expect(isKeyLane('SC', mode)).toBe(false);
  });
});

describe('generateChartFromOnsets — column pick weights', () => {
  it.each([
    [0.4968, 0],
    [0.497, 1],
    [0.503, 1],
    [0.5032, 2],
  ])('difficulty 6, rng %f → column %i (jack weight 0.05 * 0.3)', (r, col) => {
    expect(generate([0], opts(), [0, r, 0.99, 0.99])).toEqual([n(0, col)]);
  });

  it.each([
    [0.49, 0],
    [0.497, 1],
  ])('difficulty 8 still uses the low jack weight: rng %f → column %i', (r, col) => {
    expect(generate([0], opts({ difficulty: 8 }), [0, r, 0.99, 0.99])).toEqual([n(0, col)]);
  });

  it.each([
    [0.4819, 0],
    [0.49, 1],
    [0.5181, 2],
  ])('difficulty 9 allows jacks more (0.3): rng %f → column %i', (r, col) => {
    expect(generate([0], opts({ difficulty: 9 }), [0, r, 0.99, 0.99])).toEqual([n(0, col)]);
  });

  it.each([
    [0.0052, 0],
    [0.0053, 1],
  ])('a used column weighs 1/(1+0.1*uses): second pick rng %f → column %i', (r, col) => {
    // first pick → column 0 (used once); second pick from prev 0:
    // weights [0.015/1.1, 1.2, 1.4] → bound of column 0 is 0.0052174
    expect(generate([0, 2], opts(), [0, 0, 0.1, 0.99, 0.99, r, 0.99, 0.99])).toEqual([n(0, 0), n(2, col)]);
  });

  it('distance raises the weight by 0.2 per column', () => {
    // second pick from prev 0 with weights [0.0136, 1.2, 1.4]: 0.99 → column 2
    expect(generate([0, 2], opts(), [0, 0, 0.1, 0.99, 0.99, 0.99, 0.99, 0.99])).toEqual([n(0, 0), n(2, 2)]);
    // 0.47 is just past column 1's cumulative bound (0.46435)
    vi.restoreAllMocks();
    expect(generate([0, 2], opts(), [0, 0, 0.1, 0.99, 0.99, 0.47, 0.99, 0.99])).toEqual([n(0, 0), n(2, 2)]);
    vi.restoreAllMocks();
    expect(generate([0, 2], opts(), [0, 0, 0.1, 0.99, 0.99, 0.46, 0.99, 0.99])).toEqual([n(0, 0), n(2, 1)]);
  });

  it('the largest Math.random value still selects a column despite float rounding', () => {
    // 5 columns: first pick → column 4; second pick from prev 4 at MAX_RANDOM
    // leaves a rounding residue > 0 after every weight, so the last column is used.
    const notes = generate([0, 2], opts({ columnCount: 5 }), [0, 0, 0.999, 0.99, 0.99, MAX_RANDOM, 0.99, 0.99]);
    expect(notes).toEqual([n(0, 4), n(2, 4)]);
  });
});

describe('generateChartFromOnsets — density and chords', () => {
  it('keeps an onset only when the draw is strictly below the density factor', () => {
    // difficulty 5 → density (5/12)*1.2 = 0.5
    const density = Math.min(1, (5 / 12) * 1.2);
    const notes = generate([0, 1, 2], opts({ difficulty: 5 }), [0.4, density, 0.4999, 0.1, 0.99, 0.99, 0.99, 0.99, 0.99]);
    expect(notes).toEqual([n(0, 0), n(2, 2)]);
  });

  it('chord chance is (difficulty - 6) / 12 and the roll must be strictly below it', () => {
    // difficulty 9 → 0.25; a roll of exactly 0.25 adds no chord
    expect(generate([0], opts({ difficulty: 9 }), [0, 0.5, 0.99, 0.25])).toEqual([n(0, 1)]);
  });

  it('a chord goes to another free column; equal weights split exactly at the midpoint', () => {
    // difficulty 12: primary pick 0.5 → column 1; chord choices [0, 2] weigh 1.2 each,
    // a draw of 0.5 lands exactly on the boundary and takes the first.
    expect(generate([0], opts({ difficulty: 12 }), [0, 0.5, 0.99, 0, 0.5])).toEqual([n(0, 0), n(0, 1)]);
  });

  it('chord notes are counted as used columns', () => {
    // beat 0: column 1 + chord column 0. beat 2 from prev 1 with uses [1,1,0]:
    // weights [1.2/1.1, 0.09/1.1, 1.2] → 0.46 falls in column 1 (0.45977..0.49425)
    const notes = generate([0, 2], opts({ difficulty: 9 }), [0, 0, 0.5, 0.99, 0.2499, 0.5, 0.46, 0.99, 0.99]);
    expect(notes).toEqual([n(0, 0), n(0, 1), n(2, 1)]);
  });

  it('notes on one beat are ordered by column', () => {
    // primary → column 2, chord from prev 2 over [0, 1] with weights [1.4, 1.2] → column 0
    expect(generate([0], opts({ difficulty: 12 }), [0, 0.99, 0.99, 0, 0])).toEqual([n(0, 0), n(0, 2)]);
  });

  it('no chord when the only key column is already taken', () => {
    const o = opts({ difficulty: 12, keyColumnIndices: [1] });
    expect(generate([0], o, [0, 0.5, 0.99, 0])).toEqual([n(0, 1)]);
  });

  it('every generated note is playable', () => {
    const notes = generate([0], opts({ difficulty: 12 }), [0, 0.5, 0.99, 0, 0.5]);
    expect(notes.map((x) => x.noteType)).toEqual(['playable', 'playable']);
  });
});

describe('generateChartFromOnsets — onset beats', () => {
  it('an onset exactly at the audio offset becomes beat 0; earlier ones are dropped', () => {
    const notes = generate([0.5, 1, 3], opts({ audioOffsetSec: 1 }), [0, 0, 0.1, 0.99, 0.99, 0.99, 0.99, 0.99]);
    expect(notes).toEqual([n(0, 0), n(2, 2)]);
  });

  it('quantized onsets are processed in beat order', () => {
    // 2.1 → 2 and 0.1 → 0; beat 0 is picked first (column 0), then beat 2 (column 2)
    const notes = generate([2.1, 0.1], opts({ quantize: true }), [0, 0, 0.1, 0.99, 0.99, 0.99, 0.99, 0.99]);
    expect(notes).toEqual([n(0, 0), n(2, 2)]);
  });

  it('the result is sorted by beat even when onsets are not', () => {
    // Only the order is pinned: which column each onset gets depends on the
    // processing order, which is an implementation detail for unsorted input.
    const notes = generate([2, 0], opts(), [0, 0, 0.1, 0.99, 0.99, 0.99, 0.99, 0.99]);
    expect(notes.map((x) => x.beat)).toEqual([0, 2]);
    expect(notes.map((x) => x.columnIndex).sort()).toEqual([0, 2]);
  });
});

describe('generateChartFromOnsets — key columns', () => {
  it('drops key column indices outside 0..columnCount-1 and starts from the middle key', () => {
    // valid keys [0, 2]; start column is keys[1] = 2
    const o = opts({ columnCount: 4, keyColumnIndices: [-1, 0, 2, 4] });
    expect(generate([0, 2], o, [0, 0, 0, 0.99, 0.99, 0.999, 0.99, 0.99])).toEqual([n(0, 0), n(2, 2)]);
  });

  it('an empty keyColumnIndices list means every column', () => {
    expect(generate([0], opts({ keyColumnIndices: [] }), [0, 0.1, 0.99, 0.99])).toEqual([n(0, 0)]);
  });

  it('no usable key column → no chart at all, not even scratch notes', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    const o = opts({ keyColumnIndices: [5, -2], useScratch: true, scratchColumnIndex: 0, difficulty: 12 });
    expect(generateChartFromOnsets([0, 1, 2], 60, o)).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('generateChartFromOnsets — scratch', () => {
  const scratchOpts = (overrides: Partial<AutoChartOptions> = {}) =>
    opts({ columnCount: 4, keyColumnIndices: [1, 2, 3], scratchColumnIndex: 0, useScratch: true, difficulty: 5, ...overrides });

  it('routes an onset to the scratch when the roll is strictly below 0.05 + 0.012 * difficulty', () => {
    const chance = 0.05 + 5 * 0.012; // 0.11
    // beat 0: roll 0.1 → scratch. beat 1: roll exactly 0.11 → key column (pick 0 → column 1)
    const notes = generate([0, 1], scratchOpts(), [0, 0, 0.1, chance, 0, 0.99, 0.99]);
    expect(notes).toEqual([n(0, 0), n(1, 1)]);
  });

  it('a roll just under the chance at difficulty 12 (0.194) still hits the scratch', () => {
    const notes = generate([0], scratchOpts({ difficulty: 12 }), [0, 0.19]);
    expect(notes).toEqual([n(0, 0)]);
  });

  it('a roll of 0.2 misses the scratch at difficulty 12 (chance 0.194, cap 0.25)', () => {
    // pick 0 → column 1; chord roll 0.99 ≥ 0.5
    const notes = generate([0], scratchOpts({ difficulty: 12 }), [0, 0.2, 0, 0.99, 0.99]);
    expect(notes).toEqual([n(0, 1)]);
  });

  it('a negative scratch index means no scratch (no roll is made)', () => {
    expect(generate([0], opts({ useScratch: true, scratchColumnIndex: -1 }), [0, 0.1, 0.99, 0.99])).toEqual([n(0, 0)]);
  });

  it('useScratch off ignores the scratch index (no roll is made)', () => {
    expect(generate([0], opts({ useScratch: false, scratchColumnIndex: 0 }), [0, 0.1, 0.99, 0.99])).toEqual([n(0, 0)]);
  });

  it('a null scratch index means no scratch (no roll is made)', () => {
    expect(generate([0], opts({ useScratch: true, scratchColumnIndex: null }), [0, 0.1, 0.99, 0.99])).toEqual([n(0, 0)]);
  });

  it('scratch notes count as uses of that column', () => {
    // keys [0, 1] with scratch 0 also a key column. beat 0 → scratch on column 0.
    // beat 1 from prev 1: weights [1.2/1.1, 0.015] → 0.987 is past column 0 (0.98644)
    const o = opts({ columnCount: 2, scratchColumnIndex: 0, useScratch: true, difficulty: 5 });
    expect(generate([0, 1], o, [0, 0, 0.1, 0.5, 0.987, 0.99, 0.99])).toEqual([n(0, 0), n(1, 1)]);
  });

  it('no scratch note inside a long note held on the scratch column; allowed again at its end', () => {
    const o = opts({ columnCount: 2, scratchColumnIndex: 0, useScratch: true, difficulty: 5, lnRatio: 0.5 });
    const notes = generate([0, 1, 2], o, [
      0, 0, 0,
      0.5, 0, 0, 0.34, 0.99, // beat 0: no scratch, column 0, LN 2 steps → end 2
      0, 0.99, 0.99, // beat 1: column 0 held → no scratch roll, column 1
      0.1, // beat 2: hold ended → scratch roll hits column 0
    ]);
    // the hold is shortened to leave one grid step before the scratch note
    expect(notes).toEqual([n(0, 0, 1), n(1, 1), n(2, 0)]);
  });
});

describe('generateChartFromOnsets — long notes', () => {
  it.each([
    [0, 1],
    [0.34, 2],
    [0.67, 3],
    [0.99, 3],
  ])('length roll %f → %i grid steps', (r, steps) => {
    expect(generate([0], opts({ lnRatio: 0.5 }), [0, 0.1, 0.4, r, 0.99])).toEqual([n(0, 0, steps)]);
  });

  it('the long-note roll must be strictly below lnRatio', () => {
    expect(generate([0], opts({ lnRatio: 0.5 }), [0, 0.1, 0.5, 0.99])).toEqual([n(0, 0)]);
  });

  it('a held column takes no notes until the hold ends; a tap does not hold it', () => {
    const o = opts({ columnCount: 1, lnRatio: 0.5 });
    const notes = generate([0, 1, 3, 5], o, [
      0, 0, 0, 0,
      0.5, 0, 0.34, 0.99, // beat 0: LN to 2
      // beat 1: inside the hold, nothing drawn
      0.5, 0.99, 0.99, // beat 3: tap
      0.5, 0.99, 0.99, // beat 5: tap
    ]);
    expect(notes).toEqual([n(0, 0, 2), n(3, 0), n(5, 0)]);
  });

  it('a hold ending exactly on the next note leaves no room and becomes a tap', () => {
    const o = opts({ columnCount: 1, lnRatio: 0.5 });
    expect(generate([0, 1], o, [0, 0, 0.5, 0, 0, 0.99, 0.5, 0.99, 0.99])).toEqual([n(0, 0), n(1, 0)]);
  });

  it('a hold is shortened to end one grid step before the next note', () => {
    const o = opts({ columnCount: 1, lnRatio: 0.5 });
    expect(generate([0, 3], o, [0, 0, 0.5, 0, 0.67, 0.99, 0.5, 0.99, 0.99])).toEqual([n(0, 0, 2), n(3, 0)]);
  });

  it('a hold that already ends a step or more before the next note is left as is', () => {
    // hold 0→1, next note at 3: never lengthened up to the gap
    const o = opts({ columnCount: 1, lnRatio: 0.5 });
    expect(generate([0, 3], o, [0, 0, 0.5, 0, 0, 0.99, 0.5, 0.99, 0.99])).toEqual([n(0, 0, 1), n(3, 0)]);
  });

  it('a hold shortened to exactly one grid step is kept', () => {
    const o = opts({ columnCount: 1, lnRatio: 0.5 });
    expect(generate([0, 2], o, [0, 0, 0.5, 0, 0.34, 0.99, 0.5, 0.99, 0.99])).toEqual([n(0, 0, 1), n(2, 0)]);
  });

  it('a hold that would be shorter than one grid step is dropped', () => {
    // off-grid next note at 1.5: one step before it is 0.5, less than one step after 0
    const o = opts({ columnCount: 1, lnRatio: 0.5 });
    expect(generate([0, 1.5], o, [0, 0, 0.5, 0, 0, 0.99, 0.5, 0.99, 0.99])).toEqual([n(0, 0), n(1.5, 0)]);
  });

  it('a hold with no later note in its column keeps its length', () => {
    const o = opts({ lnRatio: 0.5 });
    // column 0 holds 0→3, the next note goes to column 2
    expect(generate([0, 1], o, [0, 0, 0.1, 0, 0.67, 0.99, 0.99, 0.99, 0.99])).toEqual([n(0, 0, 3), n(1, 2)]);
  });

  it('hold lengths follow per-measure grid overrides', () => {
    // measure 1 (beats 4-8) is divided into 8 → half-beat steps
    const o = opts({ columnCount: 1, lnRatio: 0.5, gridSnapOverrides: new Map([[1, 8]]) });
    expect(generate([4, 6], o, [0, 0, 0.5, 0, 0.67, 0.99, 0.5, 0.99, 0.99])).toEqual([n(4, 0, 5.5), n(6, 0)]);
  });

  it('the gap before the next note is the grid step just before it (previous measure at a barline)', () => {
    // hold 2→4 in measure 0 (1-beat steps), next note at 4 = start of measure 1 (half-beat steps):
    // the gap is measure 0's step, so the hold ends at 3
    const o = opts({ columnCount: 1, lnRatio: 0.5, gridSnapOverrides: new Map([[1, 8]]) });
    expect(generate([2, 4], o, [0, 0, 0.5, 0, 0.34, 0.99, 0.5, 0.99, 0.99])).toEqual([n(2, 0, 3), n(4, 0)]);
  });
});

// --- onset detection ---

function fakeBuffer(channels: Float32Array[], sampleRate = 1000): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
    duration: channels[0].length / sampleRate,
    getChannelData: (ch: number) => {
      if (!Number.isInteger(ch) || ch < 0 || ch >= channels.length) throw new RangeError(`IndexSizeError: channel ${ch}`);
      return channels[ch];
    },
  } as unknown as AudioBuffer;
}

/** Silence of `length` samples with constant-amplitude spans [start, end). */
function signal(length: number, spans: Array<[number, number, number]>): Float32Array {
  const d = new Float32Array(length);
  for (const [s, e, a] of spans) for (let i = s; i < e; i++) d[i] = a;
  return d;
}

// At 1000 Hz: hop 10 samples, window 20 samples, minimum gap 30 samples.
describe('detectOnsetsFromBuffer', () => {
  it('reports the first window whose energy jumps, in seconds', () => {
    // a step at sample 100 is half inside the window at 90 → onset at 0.09 s
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[100, 200, 1]])]), 0.1)).toEqual([0.09]);
  });

  it('uses the mean squared amplitude against threshold²', () => {
    // a full-scale step raises the mean energy by 0.5 per window
    const buf = fakeBuffer([signal(300, [[100, 200, 1]])]);
    expect(detectOnsetsFromBuffer(buf, 0.7)).toEqual([0.09]); // 0.5 > 0.49
    expect(detectOnsetsFromBuffer(buf, 0.71)).toEqual([]); // 0.5 < 0.5041
  });

  it('the energy rise must be strictly greater than threshold²', () => {
    // 5 full-scale samples entering a 20-sample window → rise of exactly 0.25 at 0.08 s
    const buf = fakeBuffer([signal(300, [[95, 100, 1]])]);
    expect(detectOnsetsFromBuffer(buf, 0.5)).toEqual([]); // 0.25 is not > 0.25
    expect(detectOnsetsFromBuffer(buf, 0.49)).toEqual([0.08]); // 0.25 > 0.2401
  });

  it('default threshold is 0.1 (energy rise 0.01)', () => {
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[100, 200, 0.2]])]))).toHaveLength(1); // rise 0.02
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[100, 200, 0.1]])]))).toEqual([]); // rise 0.005
  });

  it('a rise 20 ms after an onset is merged into it; one 40 ms later is reported', () => {
    // The exact 30 ms boundary is deliberately not pinned here: see the known-bug test below.
    // rises at 90 and 110 (20 samples apart → merged)
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[100, 105, 1], [120, 130, 1]])]), 0.1)).toEqual([0.09]);
    // rises at 90 and 130 (40 samples apart → both)
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(400, [[100, 110, 1], [140, 160, 1]])]), 0.1)).toEqual([0.09, 0.13]);
  });

  it('separate hits far apart are all reported', () => {
    const buf = fakeBuffer([signal(600, [[100, 150, 1], [300, 350, 1]])]);
    expect(detectOnsetsFromBuffer(buf, 0.1)).toEqual([0.09, 0.29]);
  });

  it('detects a hit in the first 60 ms of the audio', () => {
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(200, [[50, 100, 1]])]), 0.1)).toEqual([0.04]);
  });

  it('a steady or falling level is not an onset', () => {
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[0, 300, 0]])]), 0.1)).toEqual([]);
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[100, 300, 1]])]), 0.1)).toEqual([0.09]);
    // full scale then a drop to half: only the initial rise counts
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[100, 150, 1], [150, 300, 0.5]])]), 0.1)).toEqual([0.09]);
  });

  it('mixes all channels so a hard-panned hit is detected at half amplitude', () => {
    // right channel only: mono = 0.5 → energy rise 0.125 per window
    const buf = fakeBuffer([signal(300, []), signal(300, [[100, 200, 1]])]);
    expect(detectOnsetsFromBuffer(buf, 0.3)).toEqual([0.09]); // 0.125 > 0.09
    expect(detectOnsetsFromBuffer(buf, 0.36)).toEqual([]); // 0.125 < 0.1296
  });

  it('a hit on the left channel only is detected too', () => {
    const buf = fakeBuffer([signal(300, [[100, 200, 1]]), signal(300, [])]);
    expect(detectOnsetsFromBuffer(buf, 0.3)).toEqual([0.09]);
  });

  it('scales hop and window with the sample rate', () => {
    // 2000 Hz: hop 20, window 40; step at 200 → first rising window at 180
    const buf = fakeBuffer([signal(600, [[200, 400, 1]])], 2000);
    expect(detectOnsetsFromBuffer(buf, 0.1)).toEqual([0.09]);
  });

  // KNOWN BUGS in detectOnsetsFromBuffer. These assert the CORRECT behaviour and are
  // marked it.fails because the current code gets it wrong. When the bug is fixed the
  // test starts failing: change it.fails to it. Do not "fix" the expectation instead.
  it.fails('KNOWN BUG: a hit at the very start of the audio is reported at 0 s', () => {
    // lastOnset starts at -minGapSamples and the gap check is strict, so i = 0 is rejected
    // (0 - (-30) > 30 is false). Fix: start lastOnset at -Infinity (or compare with >=).
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[0, 100, 1]])]), 0.1)).toEqual([0]);
  });

  it.fails('KNOWN BUG: a hit in the last full window is reported', () => {
    // the loop runs while i < length - windowSize, so the window at 280 (280..299) is skipped.
    // Fix: loop while i <= length - windowSize.
    expect(detectOnsetsFromBuffer(fakeBuffer([signal(300, [[290, 300, 1]])]), 0.1)).toEqual([0.28]);
  });
});

// --- Markov chain ---

describe('buildMarkovModel', () => {
  it('orders notes by beat before counting transitions', () => {
    const model = buildMarkovModel([{ beat: 1, columnIndex: 2 }, { beat: 0, columnIndex: 1 }], 7, 0.25);
    expect([...model.keys()]).toEqual(['1']);
    expect([...model.get('1')!.entries()]).toEqual([['2_4', 1]]);
  });

  it('measures the time delta in grid steps', () => {
    const model = buildMarkovModel([{ beat: 0, columnIndex: 0 }, { beat: 0.5, columnIndex: 1 }, { beat: 1.25, columnIndex: 0 }], 7, 0.25);
    expect(model.get('0')!.get('1_2')).toBe(1);
    expect(model.get('1')!.get('0_3')).toBe(1);
  });

  it('a chord (same beat) counts as one step so suggestions always advance', () => {
    const model = buildMarkovModel([{ beat: 0, columnIndex: 1 }, { beat: 0, columnIndex: 3 }], 7, 0.25);
    expect([...model.get('1')!.entries()]).toEqual([['3_1', 1]]);
  });

  it('caps the delta at 8 steps', () => {
    const model = buildMarkovModel([{ beat: 0, columnIndex: 0 }, { beat: 2.25, columnIndex: 1 }], 7, 0.25);
    expect([...model.get('0')!.keys()]).toEqual(['1_8']);
  });
});

describe('suggestPattern', () => {
  const twoWay = () => new Map([['0', new Map([['1_1', 1], ['2_2', 1]])]]);

  it('picks transitions in proportion to their counts (exact half → first)', () => {
    let r = 0.5;
    const rng = () => r;
    expect(suggestPattern(twoWay(), 0, 0, 7, 1, 0.25, rng)).toEqual([n(0.25, 1)]);
    r = 0.5001;
    expect(suggestPattern(twoWay(), 0, 0, 7, 1, 0.25, rng)).toEqual([n(0.5, 2)]);
    r = 0.75;
    expect(suggestPattern(twoWay(), 0, 0, 7, 1, 0.25, rng)).toEqual([n(0.5, 2)]);
    r = 0;
    expect(suggestPattern(twoWay(), 0, 0, 7, 1, 0.25, rng)).toEqual([n(0.25, 1)]);
  });

  it('weights by count: 3:1 sends draws up to 0.75 to the first transition', () => {
    const model = new Map([['0', new Map([['4_1', 3], ['5_1', 1]])]]);
    expect(suggestPattern(model, 0, 0, 7, 1, 1, () => 0.74)).toEqual([n(1, 4)]);
    expect(suggestPattern(model, 0, 0, 7, 1, 1, () => 0.76)).toEqual([n(1, 5)]);
  });

  it('an empty transition table falls back to a random column one step ahead', () => {
    const model = new Map([['0', new Map<string, number>()]]);
    expect(suggestPattern(model, 2, 0, 7, 1, 0.5, () => 0.5)).toEqual([n(2.5, 3)]);
    expect(suggestPattern(new Map(), 0, 0, 7, 1, 1, () => 0.99)).toEqual([n(1, 6)]);
  });

  it('a zero delta still advances one grid step', () => {
    const model = new Map([['0', new Map([['1_0', 1]])]]);
    expect(suggestPattern(model, 0, 0, 7, 1, 0.25, () => 0)).toEqual([n(0.25, 1)]);
  });

  it('chains from the column it just produced', () => {
    const model = new Map([
      ['0', new Map([['2_1', 1]])],
      ['2', new Map([['0_2', 1]])],
    ]);
    expect(suggestPattern(model, 0, 0, 7, 3, 0.5, () => 0.3)).toEqual([n(0.5, 2), n(1.5, 0), n(2, 2)]);
  });
});
