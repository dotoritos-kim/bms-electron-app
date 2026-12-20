/**
 * canvas-pointer-2: dragging a long note's end cap past the next long note in
 * the same lane (NoteChartEditor resizeEndBeat → onNoteUpdate = store.updateNote
 * with { endBeat }) is accepted without any overlap check. The chart then holds
 * LN A(4→8) with LN B(6→7) inside it. The 5x channel writer emits objects at
 * beats 4, 6, 7, 8 and the parser pairs them as LN(4→6) + LN(7→8): after
 * Ctrl+S + reopen the chart is different, and the save only says "saved".
 *
 * Correct behaviour pinned here: the long notes the editor shows after the
 * resize survive save + reopen unchanged (the store may clamp/refuse the
 * overlapping end so there is nothing to lose), or the save warns the user.
 */
import { openChart, saveChart, reopen, useEditorStore } from '../../utils/saveRoundTrip';

const TEXT = [
  '#PLAYER 1', '#GENRE t', '#TITLE ln', '#ARTIST me', '#BPM 120', '#PLAYLEVEL 1', '#RANK 3',
  '',
  '#WAV01 01.wav',
  '#WAV02 02.wav',
  '',
  // Lane 1 long notes: A beat 4→5, B beat 6→7 (measure 1)
  '#00151:01010202',
  '',
].join('\n');

const st = () => useEditorStore.getState();
const lns = () => st().notes
  .filter((n) => n.noteType === 'playable')
  .map((n) => `${n.column}:${n.tick}->${n.endTick ?? '-'}`)
  .sort();

describe('canvas-pointer-2: LN end dragged over the next LN in the lane', () => {
  it('keeps the shown long notes through save + reopen, or warns', async () => {
    const opened = await openChart({ text: TEXT });
    expect(lns()).toEqual(['1:3840->4800', '1:5760->6720']);

    // Select tool: drag A's end cap up past B to beat 8 (what handlePointerUp sends).
    const a = st().notes.find((n) => n.noteType === 'playable' && n.tick === 3840)!;
    st().updateNote(a.id, { endBeat: 8 });
    const shown = lns();

    const saved = saveChart(opened);
    expect(saved.ok).toBe(true);
    const warned = saved.toasts.some((t) => t.type === 'warning' || t.type === 'error');

    await reopen(saved);
    const reloaded = lns();

    if (!warned) expect(reloaded).toEqual(shown);
  });
});
