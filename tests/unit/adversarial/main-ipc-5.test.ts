// @vitest-environment node

/**
 * main-ipc-5: keysound import copies whatever the user picks under the
 * dialog's "All Files" filter, and the "never overwrite" guard only knows the
 * base names of AUDIO files already in the chart folder.
 *
 * A non-audio pick (`another.bms`, `chart.bms.meta`, `bg.png`, ...) therefore
 * has no entry in `takenBases`, keeps its original name and is written with a
 * plain `copyFile(src, dest)`, which replaces a same-named file in the chart
 * folder without asking: another difficulty saved yesterday, the sidecar, or
 * the chart that is open right now.
 *
 * Correct behaviour pinned here:
 *  - a file that already exists in the chart folder is never the destination
 *    of a copy from somewhere else, whatever its extension;
 *  - keysound import only brings in audio files (the renderer registers every
 *    returned name as a #WAV definition, and audio:readBatch only resolves
 *    audio extensions, so a non-audio entry can never sound anyway).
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
  },
  BrowserWindow: {
    fromWebContents: vi.fn(() => ({ focus: vi.fn() })),
  },
}));

vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  readdir: vi.fn(),
  stat: vi.fn(),
  copyFile: vi.fn(),
  rename: vi.fn(),
  unlink: vi.fn(),
}));

import { dialog } from 'electron';
import { readdir, stat, copyFile } from 'fs/promises';
import { registerFileIpc } from '../../../src/main/ipc/file';

const mockDialog = vi.mocked(dialog);
const mockReaddir = vi.mocked(readdir);
const mockStat = vi.mocked(stat);
const mockCopyFile = vi.mocked(copyFile);

const fakeEvent = { sender: {} } as never;

function importKeysounds(bmsPath: string): Promise<unknown> {
  const handler = mockHandlers.get('file:importKeysounds');
  if (!handler) throw new Error('file:importKeysounds is not registered');
  return handler(fakeEvent, bmsPath);
}

/** Forward-slash form so the assertions read the same on every platform. */
const norm = (p: unknown) => String(p).replace(/\\/g, '/');
const copySources = () => mockCopyFile.mock.calls.map((c) => norm(c[0]));
const copyDests = () => mockCopyFile.mock.calls.map((c) => norm(c[1]));

beforeEach(() => {
  vi.clearAllMocks();
  mockHandlers.clear();
  registerFileIpc();
  mockCopyFile.mockResolvedValue(undefined);
  // Sizes differ, so nothing is ever treated as "an identical copy".
  mockStat.mockImplementation(async (p) => ({ size: norm(p).length }) as never);
});

describe('main-ipc-5: keysound import must not replace files in the chart folder', () => {
  it('still copies an ordinary audio pick (setup sanity check)', async () => {
    mockReaddir.mockResolvedValueOnce(['chart.bms'] as never);
    mockDialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['/backup/kick.wav'] });

    await importKeysounds('/songs/chart.bms');

    expect(copySources()).toEqual(['/backup/kick.wav']);
    expect(copyDests()).toEqual(['/songs/kick.wav']);
  });

  it('does not overwrite another chart of the same name that is already in the folder', async () => {
    // Working folder: the open chart plus another difficulty saved earlier.
    mockReaddir.mockResolvedValueOnce(['chart.bms', 'another.bms', 'another.bms.meta'] as never);
    // "All Files" filter, same-named chart + sidecar picked from a backup folder.
    mockDialog.showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: ['/backup/another.bms', '/backup/another.bms.meta'],
    });

    await importKeysounds('/songs/chart.bms');

    expect(copyDests()).not.toContain('/songs/another.bms');
    expect(copyDests()).not.toContain('/songs/another.bms.meta');
  });

  it('does not overwrite the chart that is open in the editor', async () => {
    mockReaddir.mockResolvedValueOnce(['chart.bms'] as never);
    mockDialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['/backup/chart.bms'] });

    await importKeysounds('/songs/chart.bms');

    expect(copyDests()).not.toContain('/songs/chart.bms');
  });

  it('copies only the audio files out of a mixed "select all" pick', async () => {
    mockReaddir.mockResolvedValueOnce(['chart.bms'] as never);
    mockDialog.showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: ['/package/kick.wav', '/package/readme.txt', '/package/bg.png', '/package/hyper.bms'],
    });

    await importKeysounds('/songs/chart.bms');

    // Only the audio file reaches the chart folder.
    expect(copySources()).toEqual(['/package/kick.wav']);
  });
});
