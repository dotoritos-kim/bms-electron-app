// @vitest-environment node

/**
 * main-ipc-8: "Save As" writes and returns a path that is not a chart file.
 *
 * `file:saveAs` takes whatever the native dialog returns (the dialog offers an
 * "All Files" filter, and Windows keeps a typed registered extension such as
 * `.txt`), writes the chart there and hands the path back. Every other chart
 * handler (`file:readBms`, `file:saveMeta`, `file:checkAutoSave` ...) refuses a
 * path without a chart extension, and Editor.tsx switches to the returned path
 * right away, so the editor remounts on a file it cannot open: the sidecar is
 * not written and the user lands on the "cannot open file" screen.
 *
 * Invariant pinned here: whatever `file:saveAs` resolves with must be a path
 * the rest of the file IPC accepts, and the chart must not be written under a
 * non-chart name. (Appending a chart extension, or refusing the save, both
 * satisfy it.)
 */

const mockHandlers = new Map<string, Function>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      mockHandlers.set(channel, handler);
    }),
  },
  dialog: {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
    showMessageBox: vi.fn(),
  },
  BrowserWindow: {
    fromWebContents: vi.fn(() => ({ focus: vi.fn() })),
  },
  app: { getLocale: () => 'en' },
}));

vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  readdir: vi.fn(),
  stat: vi.fn(),
  access: vi.fn(),
  copyFile: vi.fn(),
  rename: vi.fn(),
  unlink: vi.fn(),
}));

vi.mock('../../../src/main/store/localeStore', () => ({
  resolveInitialLocale: async () => 'en',
}));

import { dialog } from 'electron';
import { readFile, writeFile, stat, access, rename, unlink } from 'fs/promises';
import { registerFileIpc } from '../../../src/main/ipc/file';

const mockDialog = vi.mocked(dialog);
const mockReadFile = vi.mocked(readFile);
const mockWriteFile = vi.mocked(writeFile);
const mockRename = vi.mocked(rename);

const fakeEvent = { sender: {} } as any;

function getHandler(channel: string): Function {
  const handler = mockHandlers.get(channel);
  if (!handler) throw new Error(`No handler for channel: ${channel}`);
  return handler;
}

/** Runs Save As with the dialog answering `dialogPath`; a refusal counts as "nothing saved". */
async function saveAsVia(dialogPath: string): Promise<{ result: string | null; written: string[] }> {
  // Answer once, then cancel, so a handler that asks again still terminates.
  mockDialog.showSaveDialog
    .mockResolvedValueOnce({ canceled: false, filePath: dialogPath })
    .mockResolvedValue({ canceled: true, filePath: '' });
  const result: string | null = await getHandler('file:saveAs')(fakeEvent, '#TITLE t\n', 'chart.bms').catch(() => null);
  const written = [
    ...mockWriteFile.mock.calls.map((c) => String(c[0])),
    ...mockRename.mock.calls.map((c) => String(c[1])),
  ];
  return { result, written };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockHandlers.clear();
  mockWriteFile.mockResolvedValue(undefined);
  mockRename.mockResolvedValue(undefined);
  vi.mocked(unlink).mockResolvedValue(undefined);
  mockReadFile.mockResolvedValue(Buffer.from('#TITLE t\n') as never);
  // Nothing exists yet at any path the handler may probe.
  vi.mocked(stat).mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
  vi.mocked(access).mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
  registerFileIpc();
});

// A registered extension typed into the name box / "All Files" with no extension.
const NON_CHART_PATHS = ['/songs/pack/chart.txt', '/songs/pack/chart'];

describe('main-ipc-8: file:saveAs with a non-chart file name', () => {
  it.each(NON_CHART_PATHS)('returns a path the editor can open afterwards (dialog: %s)', async (dialogPath) => {
    const { result } = await saveAsVia(dialogPath);

    if (result !== null) {
      // Editor.tsx:1098 writes the sidecar to the returned path, then remounts
      // on it and reads it (useLocalBmsFile → file:readBms).
      await expect(getHandler('file:saveMeta')(fakeEvent, result, '{}')).resolves.toBe(true);
      await expect(getHandler('file:readBms')(fakeEvent, result)).resolves.toBeDefined();
    }
  });

  it.each(NON_CHART_PATHS)('does not write the chart under the non-chart name (dialog: %s)', async (dialogPath) => {
    const { written } = await saveAsVia(dialogPath);

    expect(written).not.toContain(dialogPath);
    expect(written).not.toContain(dialogPath + '.tmp');
  });

  // Guard for the fix: a chart extension the user picked is kept as it is.
  it.each(['/songs/pack/chart.pms', '/songs/pack/CHART.BME'])('keeps a chart extension (%s)', async (dialogPath) => {
    const { result, written } = await saveAsVia(dialogPath);

    expect(result).toBe(dialogPath);
    expect(written).toContain(dialogPath);
  });
});
