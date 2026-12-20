/**
 * core-writer-3: two long notes overlapping in the same lane (here: the first
 * one's end cap dragged past the second one's head — NoteChartEditor resize →
 * store.updateNote(id, { endBeat })) are written as start A, start B, end A,
 * end B on the 5x channel. Re-reading pairs them (A start→B start),
 * (A end→B end): ranges change and B's keysound (02) is lost, with no warning.
 *
 * Correct: whatever the fix (block the overlap in the editor, or cut A before
 * B's head when writing), the second long note must survive save + reopen
 * with its own range and keysound, and the first must still start at its own
 * head with its own keysound and end no later than B's head.
 */
import { openChart, saveChart, reopen, useEditorStore } from '../../utils/saveRoundTrip';

const TEXT = [
  '#PLAYER 1', '#GENRE t', '#TITLE ln', '#ARTIST a', '#BPM 120', '#PLAYLEVEL 1', '#RANK 3', '#TOTAL 200',
  '#LNTYPE 1',
  '#WAV01 a.wav', '#WAV02 b.wav',
  // lane 1 (channel 51): A = beat 0..2 (#01), B = beat 3..4 (#02)
  '#00051:0100000001000200',
  '#00151:02',
].join('\r\n') + '\r\n';

const lane1Lns = () => useEditorStore.getState().notes
  .filter((n) => n.column === '1' && n.noteType === 'playable')
  .map((n) => ({ tick: n.tick, endTick: n.endTick, keysound: n.keysound }))
  .sort((a, b) => a.tick - b.tick);

describe('core-writer-3: overlapping long notes in one lane', () => {
  it('keeps the second long note (range and keysound) after save + reopen', async () => {
    const opened = await openChart({ text: TEXT });
    expect(lane1Lns()).toEqual([
      { tick: 0, endTick: 1920, keysound: '01' },
      { tick: 2880, endTick: 3840, keysound: '02' },
    ]);

    // Drag A's end cap past B's head to beat 3.5
    const a = useEditorStore.getState().notes.find((n) => n.column === '1' && n.tick === 0)!;
    useEditorStore.getState().updateNote(a.id, { endBeat: 3.5 });

    const saved = saveChart(opened);
    expect(saved.ok).toBe(true);
    await reopen(saved);

    const after = lane1Lns();
    // B intact
    expect(after).toContainEqual({ tick: 2880, endTick: 3840, keysound: '02' });
    // A still starts at its own head with its own keysound, as a long note ending at or before B's head
    const a2 = after.find((n) => n.tick === 0);
    expect(a2?.keysound).toBe('01');
    expect(a2?.endTick).toBeDefined();
    expect(a2!.endTick!).toBeLessThanOrEqual(2880);
  });
});
