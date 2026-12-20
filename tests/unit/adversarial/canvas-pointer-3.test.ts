/**
 * canvas-pointer-3: a note placed with the keysound panel's "00 무음 / No Sound"
 * entry (canvas addNote tool passes currentKeysound '00' straight to
 * store.addNote, NoteChartEditor.tsx onNoteAdd) is written by the BMS writer as
 * object value '00', which in BMS means "empty slot". The note silently
 * disappears from the file: handleSave skips '00' in its undefined-WAV check
 * and the writer raises no warning, so the user only sees the success toast.
 *
 * Correct behaviour pinned here: after Ctrl+S, either the silent note survives
 * a reopen, or the save tells the user (warning toast / writer warning) that it
 * was not written.
 */
import { openChart, saveChart, reopen, useEditorStore } from '../../utils/saveRoundTrip';

const TEXT = [
  '#PLAYER 1', '#GENRE t', '#TITLE silent', '#ARTIST me', '#BPM 120', '#PLAYLEVEL 1', '#RANK 3',
  '',
  '#WAV01 01.wav',
  '',
  '#00111:01',
  '',
].join('\n');

const st = () => useEditorStore.getState();

describe('canvas-pointer-3: silent (00) notes vanish on save without warning', () => {
  it('keeps a No-Sound note through save + reopen, or warns that it was dropped', async () => {
    const opened = await openChart({ text: TEXT });
    expect(st().notes.filter((n) => n.noteType === 'playable')).toHaveLength(1);

    // Keysound panel: "00 무음" selected, then the add-note tool clicks lane 2 at beat 6.
    st().addNote({
      beat: 6, measure: 0, fraction: 0, tick: 6 * 960,
      column: '2', keysound: '00', noteType: 'playable', channel: '', bgmChannel: undefined,
    } as never);
    expect(st().notes.filter((n) => n.noteType === 'playable')).toHaveLength(2);

    const saved = saveChart(opened);
    expect(saved.ok).toBe(true);

    await reopen(saved);
    const preserved = st().notes.filter((n) => n.noteType === 'playable').length === 2;
    const warned = saved.toasts.some((t) => t.type === 'warning' || t.type === 'error')
      || saved.warnings.length > 0;

    expect({ preserved, warned, toasts: saved.toasts.map((t) => `${t.type}:${t.key ?? t.message}`) })
      .toMatchObject(preserved ? { preserved: true } : { warned: true });
  });
});
