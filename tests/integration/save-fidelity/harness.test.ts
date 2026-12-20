/**
 * Smoke test of the save round-trip harness (tests/utils/saveRoundTrip.ts):
 * open → Ctrl+S → reopen shows the same chart, and saving again writes the
 * same bytes.
 */
import {
  openChart, saveChart, reopen, snapshot, diffSnapshots, bytesEqual, readRepoFile, mulberry32, useEditorStore,
} from '../../utils/saveRoundTrip';

describe('save round-trip harness', () => {
  it('test-chart.bms: open → save → reopen is the same chart, and a second save is byte-identical', async () => {
    const opened = await openChart({ bytes: readRepoFile('tests/e2e/fixtures/test-chart.bms'), fileName: 'test-chart.bms' });
    const shown = snapshot();
    expect(shown.notes.length).toBeGreaterThan(0);
    expect(shown.hasUnsavedChanges).toBe(false);

    const saved = saveChart(opened);
    expect(saved.ok).toBe(true);
    expect(saved.toasts.map((toast) => toast.key)).toEqual(['editor:routes.editor.toast.saved']);
    expect(saved.metaJson).toBeNull(); // nothing to keep in a sidecar, and none existed
    expect(diffSnapshots(shown, snapshot())).toEqual([]); // saving does not change what is shown

    const reopened = await reopen(saved);
    expect(diffSnapshots(shown, snapshot())).toEqual([]);

    const savedAgain = saveChart(reopened);
    expect(bytesEqual(saved.bytes, savedAgain.bytes)).toBe(true);
    expect(savedAgain.metaJson).toBeNull();
  });

  it('an edit is dirty, is in the saved file, and comes back on reopen', async () => {
    const opened = await openChart({ bytes: readRepoFile('tests/e2e/fixtures/test-chart.bms'), fileName: 'test-chart.bms' });
    const before = snapshot();
    const first = useEditorStore.getState().notes[0];
    useEditorStore.getState().deleteNotes([first.id]);
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(true);

    const edited = snapshot();
    expect(diffSnapshots(before, edited, { ignore: ['hasUnsavedChanges'] })).toHaveLength(1);

    const saved = saveChart(opened);
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(false);
    await reopen(saved);
    expect(diffSnapshots(edited, snapshot(), { ignore: ['hasUnsavedChanges'] })).toEqual([]);
  });

  it('mulberry32 is deterministic', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seq = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(seq);
    expect(seq.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});
