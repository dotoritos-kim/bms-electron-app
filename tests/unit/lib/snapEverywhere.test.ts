/**
 * Snapping on the grid the editor draws, everywhere a beat is produced:
 * each measure is divided from its own start using its real length (#xxx02)
 * and its own division (per-measure override). A fixed 4/gridSnap step counted
 * from beat 0 put notes between the drawn lines.
 */
import {
  measureFractionToBeat,
  measureStartBeat,
  nextGridLineAfter,
  minLongNoteEnd,
  snapBeatToMeasureGrid,
} from '@rhythm-archive/bms-editor';
import { useEditorStore } from '../../../src/renderer/stores/editorStore';
import { generateChartFromOnsets } from '../../../src/renderer/lib/autoChart';
import type { EditableBMSNote } from '@rhythm-archive/bms-core';

const THREE_FOUR_AT_1 = new Map([[1, 0.75]]);

describe('measure grid helpers', () => {
  it('measureFractionToBeat follows real measure lengths', () => {
    // measure 1 is 3 beats: measure 2 starts at 7, not 8
    expect(measureStartBeat(2, THREE_FOUR_AT_1)).toBe(7);
    expect(measureFractionToBeat(2, 0.5, THREE_FOUR_AT_1)).toBe(9);
    expect(measureFractionToBeat(1, 0.5, THREE_FOUR_AT_1)).toBe(5.5);
    expect(measureFractionToBeat(3, 0.25)).toBe(13);
  });

  it('nextGridLineAfter steps on the measure grid and crosses measure ends', () => {
    // 3/4 measure from beat 4: 16 divisions of 3 beats
    expect(nextGridLineAfter(4, 16, THREE_FOUR_AT_1)).toBeCloseTo(4 + 3 / 16, 9);
    expect(nextGridLineAfter(6.9, 16, THREE_FOUR_AT_1)).toBe(7);
    // per-measure override 24 → 1/6 beat
    expect(nextGridLineAfter(0, 16, undefined, new Map([[0, 24]]))).toBeCloseTo(1 / 6, 9);
    // from between lines → the next line
    expect(nextGridLineAfter(0.1, 16)).toBe(0.25);
  });

  it('minLongNoteEnd is one step of the drawn grid, not max(4/gridSnap, 0.25)', () => {
    expect(minLongNoteEnd(0, 32)).toBe(0.125);
    expect(minLongNoteEnd(0, 16, undefined, new Map([[0, 24]]))).toBeCloseTo(1 / 6, 9);
    expect(minLongNoteEnd(4, 16, THREE_FOUR_AT_1)).toBeCloseTo(4 + 3 / 16, 9);
    // at least minLength, still on a grid line
    expect(minLongNoteEnd(0, 16, undefined, undefined, 0.3)).toBe(0.5);
    // snapping off: one local step from the head
    expect(minLongNoteEnd(0.1, 16, undefined, undefined, 0, false)).toBeCloseTo(0.35, 9);
  });
});

function note(id: string, beat: number, overrides: Partial<EditableBMSNote> = {}): EditableBMSNote {
  return {
    id, tick: Math.round(beat * 960), beat, measure: 0, fraction: 0,
    column: '1', keysound: '01', noteType: 'playable', channel: '',
    ...overrides,
  } as EditableBMSNote;
}

const s = () => useEditorStore.getState();
const byId = (id: string) => s().notes.find((n) => n.id === id)!;

describe('store: long notes and paste on the drawn grid', () => {
  beforeEach(() => {
    useEditorStore.setState(useEditorStore.getInitialState());
  });

  it('convertToLongNotes uses the measure override step (24th → 1/6 beat)', () => {
    useEditorStore.setState({
      gridSnap: 16, minLnLength: 0, gridSnapOverrides: new Map([[0, 24]]),
      notes: [note('a', 0)], selectedNotes: new Set(['a']),
    });
    s().convertToLongNotes();
    expect(byId('a').endTick).toBe(160);
  });

  it('convertToLongNotes in a 3/4 measure is one 3/16-beat step', () => {
    useEditorStore.setState({
      gridSnap: 16, minLnLength: 0, timeSignatures: new Map([[0, 0.75]]),
      notes: [note('a', 0)], selectedNotes: new Set(['a']),
    });
    s().convertToLongNotes();
    expect(byId('a').endTick).toBe(180);
  });

  it('a long-note end stops one drawn-grid step before the next note', () => {
    useEditorStore.setState({
      gridSnap: 16, minLnLength: 0, gridSnapOverrides: new Map([[0, 24]]),
      notes: [note('a', 0), note('b', 1)],
    });
    s().updateNote('a', { endBeat: 2 });
    // next note at beat 1, the step before it is 1/6 beat → end at 5/6
    expect(byId('a').endTick).toBe(800);
  });

  it('paste lands on the grid line under a cursor left between lines', () => {
    useEditorStore.setState({ gridSnap: 16, snapEnabled: true, notes: [note('a', 0)] });
    s().selectNotes(['a']);
    s().copy();
    s().setCurrentBeat(8.1);
    s().paste();
    const beats = s().notes.map((n) => n.beat).sort((x, y) => x - y);
    expect(beats).toEqual([0, 8]);
  });

  it('paste keeps the raw cursor when snapping is off', () => {
    useEditorStore.setState({ gridSnap: 16, snapEnabled: false, notes: [note('a', 0)] });
    s().selectNotes(['a']);
    s().copy();
    s().setCurrentBeat(8.1);
    s().paste();
    const beats = s().notes.map((n) => n.beat).sort((x, y) => x - y);
    expect(beats[1]).toBeCloseTo(8.1, 3);
  });
});

describe('auto chart quantizes on the drawn grid', () => {
  it('a 3/4 first measure uses 3/16-beat steps; every note is on a drawn line', () => {
    const timeSignatures = new Map([[0, 0.75]]);
    // bpm 60 → 1 s = 1 beat
    const onsets = [0.2, 1.0, 1.4, 2.3, 3.1, 3.6, 4.4];
    const notes = generateChartFromOnsets(onsets, 60, {
      difficulty: 12, columnCount: 7, useScratch: false, lnRatio: 0.5, quantize: true,
      gridSnap: 16, bpm: 60, seed: 3, timeSignatures,
    });
    expect(notes.length).toBeGreaterThan(0);
    const onGrid = (b: number) => Math.abs(snapBeatToMeasureGrid(b, 16, timeSignatures) - b) < 1e-9;
    for (const n of notes) {
      expect(onGrid(n.beat), `head ${n.beat}`).toBe(true);
      if (n.endBeat !== undefined) expect(onGrid(n.endBeat), `end ${n.endBeat}`).toBe(true);
    }
    // 0.2 s → 0.1875 (3/16 grid), the old fixed 0.25 grid gave 0.25
    expect(notes.some((n) => Math.abs(n.beat - 0.1875) < 1e-9)).toBe(true);
  });
});
