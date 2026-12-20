// @vitest-environment node

/**
 * main-ipc-19: Home ▸ New File saved over an existing chart keeps that chart's
 * `.bms.meta` sidecar, and the editor applies it to the brand-new chart.
 *
 * `file:createNewBms` replaces only `<path>`; `<path>.meta` stays. The editor
 * then opens the new file and reads the sidecar as if it belonged to it:
 *  - `readWithSavedKeyMode` accepts the stale key mode because an empty chart
 *    has no lane object that could contradict it (0 mapped >= 0 detected), so
 *    a chart created as 7K opens as the replaced chart's 9K, and the next save
 *    rewrites `#KEYMODE` to 9K;
 *  - bookmarks, per-measure grid snap, custom colours and the minimum LN
 *    length of the replaced chart show up in the new one (Editor.tsx applies
 *    `applyMetaToState(deserializeMeta(chart.metaJson))`).
 *
 * The default file name is `<title>.bms`, so two "New File" runs with the same
 * (or the placeholder) title in one folder hit this after the OS overwrite
 * prompt.
 *
 * Real file system under os.tmpdir(); only Electron is mocked. The assertions
 * follow what the renderer does with the files (useLocalBmsFile.load and the
 * Editor's sidecar step), so they hold whichever layer drops the stale data.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { mockHandlers } = vi.hoisted(() => ({ mockHandlers: new Map<string, Function>() }));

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

import { dialog } from 'electron';
import { BMSParser, styleForKeyMode } from '@rhythm-archive/bms-core';
import { detectKeyMode } from '@rhythm-archive/bms-editor';
import type { KeyMode } from '@rhythm-archive/bms-editor';
import { registerFileIpc } from '../../../src/main/ipc/file';
import {
  keyModeMetaFields, metaKeyMode, readWithLayout, readWithSavedKeyMode,
} from '../../../src/renderer/lib/keyModePersistence';
import { playedLanes } from '../../../src/renderer/lib/keyModeLanes';
import { applyMetaToState, buildMetaFromState, deserializeMeta, serializeMeta } from '../../../src/renderer/lib/bmsMeta';

const mockDialog = vi.mocked(dialog);
const fakeEvent = { sender: {} } as never;

function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = mockHandlers.get(channel);
  if (!handler) throw new Error(`No handler for channel: ${channel}`);
  return handler(fakeEvent, ...args);
}

/** Home ▸ New File, with the save dialog answered with `path`. */
async function newFile(path: string, keyMode: KeyMode): Promise<void> {
  mockDialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: path } as never);
  const result = await invoke('file:createNewBms', { title: 'untitled', artist: '', bpm: 130, keyMode });
  expect(result).toMatchObject({ path });
}

/** Key mode the editor opens `path` in (useLocalBmsFile.load, lines 132-150). */
async function openedKeyMode(path: string): Promise<KeyMode> {
  const text = readFileSync(path, 'utf-8');
  const metaJson = (await invoke('file:readMeta', path)) as string | null;
  const parser = new BMSParser();
  const chart = parser.compileString(text);
  const notes = parser.getNotes()!.all();
  let keyMode = detectKeyMode(notes, chart.headers);
  let saved = readWithSavedKeyMode(chart, notes, metaKeyMode(metaJson), text);
  if (!saved && playedLanes(keyMode)) saved = readWithLayout(chart, keyMode, styleForKeyMode(keyMode));
  if (saved) keyMode = saved.keyMode;
  return keyMode;
}

/** Editor state taken from the sidecar when `path` is opened (Editor.tsx, sidecar step). */
async function openedSidecarState(path: string): Promise<ReturnType<typeof applyMetaToState> | null> {
  const metaJson = (await invoke('file:readMeta', path)) as string | null;
  return metaJson ? applyMetaToState(deserializeMeta(metaJson)) : null;
}

/** An earlier session: a 9K chart created here, edited (bookmark, colour, grid) and saved. */
async function existingNineKeyChart(path: string): Promise<void> {
  await newFile(path, '9K');
  const text = readFileSync(path, 'utf-8');
  const keyModeFields = keyModeMetaFields(text, '9K');
  // 9K (PMS layout) cannot be told from the text of an empty chart, so the editor records it
  expect(keyModeFields.keyMode).toBe('9K');
  const meta = buildMetaFromState({
    gridSnapOverrides: new Map([[3, 12]]),
    minLnLength: 0.5,
    bookmarks: [{ measure: 8, name: 'Chorus' }],
    customColors: { playable: '#ff0000' },
    ...keyModeFields,
  });
  await invoke('file:saveMeta', path, serializeMeta(meta));
  expect(await openedKeyMode(path)).toBe('9K');
}

let dir = '';

beforeEach(() => {
  vi.clearAllMocks();
  mockHandlers.clear();
  registerFileIpc();
  dir = mkdtempSync(join(tmpdir(), 'bms-adv-main-ipc-19-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('main-ipc-19: New File over an existing chart starts clean', () => {
  it('a new 7K chart in a fresh path opens as 7K with no sidecar state (setup sanity check)', async () => {
    const path = join(dir, 'fresh.bms');
    await newFile(path, '7K');

    expect(await openedKeyMode(path)).toBe('7K');
    expect(await openedSidecarState(path)).toBeNull();
  });

  it('opens in the key mode chosen in the New File dialog, not the replaced chart\'s', async () => {
    const path = join(dir, 'untitled.bms');
    await existingNineKeyChart(path);

    await newFile(path, '7K'); // same name, overwrite confirmed in the OS dialog
    expect(readFileSync(path, 'utf-8')).toContain('#KEYMODE 7K');

    expect(await openedKeyMode(path)).toBe('7K');
  });

  it('does not inherit the replaced chart\'s bookmarks, colours, grid snap or LN length', async () => {
    const path = join(dir, 'untitled.bms');
    await existingNineKeyChart(path);

    await newFile(path, '7K');

    const state = await openedSidecarState(path);
    expect(state?.bookmarks ?? []).toEqual([]);
    expect(state?.customColors).toBeUndefined();
    expect([...(state?.gridSnapOverrides ?? new Map())]).toEqual([]);
    expect(state?.minLnLength).toBeUndefined();
  });
});
