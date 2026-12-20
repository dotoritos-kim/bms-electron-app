// @vitest-environment node

/**
 * main-ipc-17: a save that fails leaves `<chart>.tmp` in the chart folder.
 *
 * `file:saveBms`, `file:saveAs` and `file:createNewBms` write `<path>.tmp`,
 * rename it over the chart and, when the rename fails, fall back to writing
 * the chart directly. The temp file is removed only AFTER that fallback write
 * succeeds, so when the chart itself cannot be replaced (read-only attribute,
 * file locked by another program: rename and the direct write both fail with
 * EPERM / EBUSY) the handler throws with the temp file still on disk. Every
 * retry rewrites it; nothing ever removes it.
 *
 * Correct behaviour pinned here: the save still fails (the renderer shows the
 * error), the chart on disk is untouched, and the folder holds no leftover.
 *
 * The file system is the real one under os.tmpdir(); only "replace the chart"
 * is refused, the way Windows refuses it for a read-only file (checked on
 * Windows 11 / Node 22: rename → EPERM, writeFile → EPERM).
 */

import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { blocked, mockHandlers } = vi.hoisted(() => ({
  /** Path that cannot be replaced (rename onto it / write to it → EPERM). */
  blocked: { path: '' },
  mockHandlers: new Map<string, Function>(),
}));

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

vi.mock('../../../src/main/store/localeStore', () => ({
  resolveInitialLocale: async () => 'en',
}));

vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  const eperm = (op: string, p: string) =>
    Object.assign(new Error(`EPERM: operation not permitted, ${op} '${p}'`), { code: 'EPERM' });
  return {
    ...actual,
    writeFile: vi.fn(async (p: unknown, ...rest: unknown[]) => {
      if (String(p) === blocked.path) throw eperm('open', String(p));
      return (actual.writeFile as (...a: unknown[]) => Promise<void>)(p, ...rest);
    }),
    rename: vi.fn(async (from: unknown, to: unknown) => {
      if (String(to) === blocked.path) throw eperm('rename', String(to));
      return (actual.rename as (...a: unknown[]) => Promise<void>)(from, to);
    }),
  };
});

import { dialog } from 'electron';
import { registerFileIpc } from '../../../src/main/ipc/file';

const mockDialog = vi.mocked(dialog);
const fakeEvent = { sender: {} } as never;

function getHandler(channel: string): Function {
  const handler = mockHandlers.get(channel);
  if (!handler) throw new Error(`No handler for channel: ${channel}`);
  return handler;
}

let dir = '';
let target = '';

beforeEach(() => {
  vi.clearAllMocks();
  mockHandlers.clear();
  registerFileIpc();
  dir = mkdtempSync(join(tmpdir(), 'bms-adv-main-ipc-17-'));
  target = join(dir, 'song.bms');
  writeFileSync(target, 'ORIGINAL', 'utf-8');
  blocked.path = target; // the chart is read-only / locked
});

afterEach(() => {
  blocked.path = '';
  rmSync(dir, { recursive: true, force: true });
});

describe('main-ipc-17: a failed save leaves no temp file behind', () => {
  it('file:saveBms (Ctrl+S on a read-only chart)', async () => {
    await expect(getHandler('file:saveBms')(fakeEvent, target, 'EDITED')).rejects.toThrow(/EPERM/);

    expect(readFileSync(target, 'utf-8')).toBe('ORIGINAL');
    expect(readdirSync(dir)).toEqual(['song.bms']);
  });

  it('file:saveAs (Save As onto a read-only chart)', async () => {
    mockDialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target } as never);

    await expect(getHandler('file:saveAs')(fakeEvent, 'EDITED', 'song.bms')).rejects.toThrow(/EPERM/);

    expect(readFileSync(target, 'utf-8')).toBe('ORIGINAL');
    expect(readdirSync(dir)).toEqual(['song.bms']);
  });

  it('file:createNewBms (New File onto a read-only chart)', async () => {
    mockDialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target } as never);

    await expect(
      getHandler('file:createNewBms')(fakeEvent, { title: 'song', artist: '', bpm: 130, keyMode: '7K' }),
    ).rejects.toThrow(/EPERM/);

    expect(readFileSync(target, 'utf-8')).toBe('ORIGINAL');
    expect(readdirSync(dir)).toEqual(['song.bms']);
  });
});
