/**
 * core-writer-4: a chart with #RANDOM / #IF branches is flattened to the one
 * branch Math.random picked at load. Opening it and pressing Ctrl+S without
 * any edit writes only that branch: the #RANDOM / #IF lines and the other
 * branch's objects are gone for good, and the only toast is "saved".
 *
 * Correct: either the control-flow structure survives the save, or the user
 * is told (a warning / error toast at open or at save, or the save is refused
 * until confirmed) before it is thrown away.
 */
import { openChart, saveChart } from '../../utils/saveRoundTrip';

const TEXT = [
  '#PLAYER 1', '#GENRE t', '#TITLE random', '#ARTIST a', '#BPM 120', '#PLAYLEVEL 1', '#RANK 3', '#TOTAL 200',
  '#WAV01 a.wav', '#WAV02 b.wav',
  '#00111:01010101',
  '#RANDOM 2',
  '#IF 1',
  '#00112:01000000',
  '#ENDIF',
  '#IF 2',
  '#00113:02000000',
  '#ENDIF',
  '#ENDRANDOM',
].join('\r\n') + '\r\n';

describe('core-writer-4: #RANDOM chart saved without edits', () => {
  it('keeps the branches or warns the user before discarding them', async () => {
    const opened = await openChart({ text: TEXT });
    const saved = saveChart(opened);

    const keepsStructure = /^#RANDOM\s+2/im.test(saved.bmsText)
      && /^#00112:01/m.test(saved.bmsText)
      && /^#00113:02/m.test(saved.bmsText);
    const warned = !saved.ok
      || [...opened.toasts, ...saved.toasts].some((t) => t.type === 'warning' || t.type === 'error');

    const toasts = saved.toasts.map((t) => `${t.type}:${t.key ?? t.message}`).join(', ');
    expect(keepsStructure || warned, `saved text:\n${saved.bmsText}\ntoasts: ${toasts}`).toBe(true);
  });
});
