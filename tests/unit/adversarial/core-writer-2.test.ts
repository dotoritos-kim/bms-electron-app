/**
 * core-writer-2: insertMeasure / deleteMeasure (header "+/- measure" buttons,
 * Ctrl+Shift+I / Ctrl+Shift+D -> Editor.tsx store.insertMeasure(val) /
 * store.deleteMeasure(val)) shift notes, BPM, STOP, time signatures and
 * bookmarks, but not editableChart.bgaEvents nor editableChart.extraObjects
 * (TEXT 99, extension lanes, ...). savableChart() hands those to the writer
 * unchanged, so after saving the BGA / TEXT objects sit one measure away from
 * the notes they belonged to.
 *
 * Correct behaviour pinned here: every object after the edit point moves with
 * the notes; objects inside a deleted measure are removed.
 */
import { openChart, saveChart, useEditorStore, parseBmsText } from '../../utils/saveRoundTrip';

const TEXT = [
  '#PLAYER 1', '#GENRE t', '#TITLE measures', '#ARTIST me', '#BPM 120', '#PLAYLEVEL 1', '#RANK 3',
  '',
  '#WAV01 a.wav',
  '#BMP01 a.bmp',
  '#TEXT01 hello',
  '',
  '#00111:01',
  '#00211:01',
  '#00204:01',
  '#00299:01',
  '',
].join('\n');

const st = () => useEditorStore.getState();
/** "measure:channel" of every data line with a non-empty object, sorted. */
const lines = (text: string) => parseBmsText(text).dataLines
  .filter((l) => /[1-9A-Za-z]/.test(l.data))
  .map((l) => `${l.measure}:${l.channel}`)
  .sort();

describe('core-writer-2: measure insert/delete leaves BGA and extra channels behind', () => {
  it('insertMeasure(1) moves BGA (04) and TEXT (99) with the notes of measure 2', async () => {
    const opened = await openChart({ text: TEXT });
    st().insertMeasure(1);
    const saved = saveChart(opened);
    expect(saved.ok).toBe(true);
    expect(lines(saved.bmsText)).toEqual(['2:11', '3:04', '3:11', '3:99']);
  });

  it('deleteMeasure(1) moves BGA (04) and TEXT (99) with the notes of measure 2', async () => {
    const opened = await openChart({ text: TEXT });
    st().deleteMeasure(1);
    const saved = saveChart(opened);
    expect(saved.ok).toBe(true);
    expect(lines(saved.bmsText)).toEqual(['1:04', '1:11', '1:99']);
  });
});
