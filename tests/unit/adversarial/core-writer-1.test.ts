/**
 * core-writer-1: a note whose keysound became '00' (keysound panel "delete
 * keysound" -> confirm "usages become silent (00)" -> store.removeWavDefinitions)
 * is written by channelWriter as object value '00' = empty slot. It vanishes
 * from the file with only the "saved" toast. In a #LNOBJ chart the LN head is
 * dropped but the LNOBJ end marker is still written, so on reopen the previous
 * note in that lane becomes a long note.
 *
 * Correct behaviour pinned here: after Ctrl+S + reopen the silent long note is
 * either kept, or the save warns that it was not written; in no case may an
 * unrelated note turn into a long note.
 */
import { openChart, saveChart, reopen, useEditorStore } from '../../utils/saveRoundTrip';

const TEXT = [
  '#PLAYER 1', '#GENRE t', '#TITLE lnobj', '#ARTIST me', '#BPM 120', '#PLAYLEVEL 1', '#RANK 3',
  '#LNOBJ ZZ',
  '',
  '#WAV01 a.wav',
  '#WAV02 b.wav',
  '',
  // lane 1: normal note (01) at measure 1, LN (02 .. ZZ) in measure 2
  '#00111:01',
  '#00211:02ZZ',
  '',
].join('\n');

const st = () => useEditorStore.getState();
const playable = () => st().notes.filter((n) => n.noteType === 'playable')
  .map((n) => ({ beat: n.beat, ln: n.endBeat !== undefined, ks: n.keysound }))
  .sort((a, b) => a.beat - b.beat);

describe('core-writer-1: silent (00) notes vanish on save without warning', () => {
  it('deleting a used keysound does not drop the LN head and corrupt the lane in a #LNOBJ chart', async () => {
    const opened = await openChart({ text: TEXT });
    expect(playable()).toEqual([
      { beat: 4, ln: false, ks: '01' },
      { beat: 8, ln: true, ks: '02' },
    ]);

    // Keysound panel: delete "02" (in use) and confirm "usages become silent (00)".
    st().removeWavDefinitions(['02']);
    // The dialog promises that the notes keep their keysound number and play no sound
    // (editor.json deleteUnusedConfirm); the number is kept, the WAV definition is not.
    expect(playable().map((n) => n.ks)).toEqual(['01', '02']);

    const saved = saveChart(opened);
    expect(saved.ok).toBe(true);
    const warned = saved.warnings.length > 0
      || saved.toasts.some((t) => t.type === 'warning' || t.type === 'error');

    await reopen(saved);
    const after = playable();
    // The untouched normal note at beat 4 must stay a normal note.
    expect(after.find((n) => n.beat === 4)).toEqual({ beat: 4, ln: false, ks: '01' });
    // The silenced LN is kept, or the user was told it was not saved.
    const kept = after.some((n) => n.beat === 8 && n.ln);
    expect({ kept, warned, toasts: saved.toasts.map((t) => `${t.type}:${t.key ?? t.message}`) })
      .toMatchObject(kept ? { kept: true } : { warned: true });
  });
});
