/**
 * store-notes-1: a note with the silent keysound '00' vanishes from the file on
 * Ctrl+S, with only the "saved" toast.
 *
 * The keysound panel always offers the "00 (silent)" row; with it selected the
 * add tool places playable notes with keysound '00' (editorStore.addNote does
 * not refuse it). Deleting a used #WAV definition turns the notes that used it
 * into '00' notes (removeWavDefinitions). The writer fills every slot with '00'
 * and writes the note's value '00' into it, i.e. an empty slot: the note is not
 * in the saved file, and handleSave raises no warning for it.
 *
 * Correct behaviour pinned here: a '00' note the editor shows must either still
 * be there after save + reopen, or the save must not report plain success
 * (a warning / error toast, or the save refused). If the store refuses to hold
 * a '00' note at all, there is nothing to lose and the check passes.
 */
import {
  openChart, saveChart, reopen, useEditorStore,
} from '../../utils/saveRoundTrip';
import type { Opened, SaveResult } from '../../utils/saveRoundTrip';

const CHART = [
  '#PLAYER 1',
  '#TITLE silent',
  '#ARTIST a',
  '#BPM 120',
  '#PLAYLEVEL 1',
  '#RANK 3',
  '#WAV01 a.wav',
  '#WAV02 b.wav',
  '#00111:01',
  '#00112:02',
  '#00211:01',
  '',
].join('\r\n');

function playableAt(tick: number, column: string): number {
  return useEditorStore.getState().notes
    .filter((n) => n.noteType === 'playable' && n.tick === tick && n.column === column).length;
}

function warned(saved: SaveResult): boolean {
  return !saved.ok || saved.toasts.some((t) => t.type === 'warning' || t.type === 'error');
}

async function expectSilentNoteKept(opened: Opened, tick: number, column: string): Promise<void> {
  const silentInStore = useEditorStore.getState().notes.some(
    (n) => n.noteType === 'playable' && n.tick === tick && n.column === column && n.keysound === '00',
  );
  if (!silentInStore) return; // the editor refused the '00' note: nothing can be lost
  const before = playableAt(tick, column);
  const saved = saveChart(opened);
  await reopen(saved);
  const after = playableAt(tick, column);
  // Either the note survives the round trip, or the user is told it will not.
  expect(
    { kept: after === before, warnedOrRefused: warned(saved) },
    `before=${before} after=${after} toasts=${saved.toasts.map((t) => `${t.type}:${t.key ?? t.message}`).join(' | ')}`,
  ).not.toEqual({ kept: false, warnedOrRefused: false });
}

describe('store-notes-1: silent (00) notes on save', () => {
  it('a playable note placed with the "00 (silent)" keysound is not dropped silently', async () => {
    const opened = await openChart({ text: CHART });
    const s = useEditorStore.getState();
    s.setCurrentKeysound('00');
    // Add tool: Editor passes keysound: store.currentKeysound
    s.addNote({ beat: 8, column: '3', noteType: 'playable', keysound: useEditorStore.getState().currentKeysound } as never);
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(true);
    await expectSilentNoteKept(opened, 8 * 960, '3');
  });

  it('notes made silent by deleting their #WAV definition are not dropped silently', async () => {
    const opened = await openChart({ text: CHART });
    // #00112:02 -> lane 2 at beat 4 uses WAV 02; delete that definition (confirm dialog accepted).
    expect(playableAt(4 * 960, '2')).toBe(1);
    useEditorStore.getState().removeWavDefinitions(['02']);
    await expectSilentNoteKept(opened, 4 * 960, '2');
  });
});
