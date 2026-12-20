/**
 * editor-io-2 (part C): a "leave" dialog that outlives its editor saves the
 * wrong chart.
 *
 * The plain "File > Open / Open Folder skip the unsaved-changes guard" part
 * (A/B) has the same root cause as main-ipc-2 and is pinned there.
 *
 * C) With the "unsaved changes" dialog of chart A still on screen, File > Open
 *    (native menu, reachable with the mouse while the HTML modal is open)
 *    swaps <Editor key={file.path}> to chart B. App keeps navConfirm.onSave =
 *    A's handleSaveWithCleanup closure (file.path = A), but handleSave reads
 *    the GLOBAL editor store via store.savableChart() (now chart B) and writes
 *    it to A's path: A.bms is overwritten with B.
 *
 * Only the WebGL canvas / panels of bms-editor, the play-test Player, the
 * audio worker, Home and the layout chrome are replaced.
 */
import React from 'react';
import { render, screen, act, waitFor, cleanup } from '@testing-library/react';
import type { NavigationGuard } from '../../../src/renderer/App';

vi.mock('@rhythm-archive/bms-editor', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Stub = () => null;
  return {
    ...actual,
    NoteChartEditor: Stub,
    EditorToolbar: Stub,
    EditorContextMenu: Stub,
    NoteInfoPanel: Stub,
    KeysoundPanel: Stub,
    HeaderEditorPanel: Stub,
    Minimap: Stub,
    StatusBar: Stub,
    NoteSearchDialog: Stub,
    BmsChartDiff: Stub,
  };
});

vi.mock('../../../src/renderer/routes/Player', () => ({ Player: () => null }));

vi.mock('../../../src/renderer/workers/audioScheduler.worker?worker', () => ({
  default: class {
    postMessage() {}
    terminate() {}
    addEventListener() {}
    removeEventListener() {}
  },
}));

vi.mock('../../../src/renderer/components/LanguageSwitcher', () => ({ LanguageSwitcher: () => null }));

// Home: only the way back into the editor matters (Home ▸ Edit).
vi.mock('../../../src/renderer/routes/Home', () => ({
  Home: ({ onEdit }: { onEdit: () => void }) =>
    React.createElement('button', { 'data-testid': 'home-edit', onClick: onEdit }, 'edit'),
}));

vi.mock('../../../src/renderer/components/Layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
}));

vi.mock('../../../src/renderer/i18n/BmsLibI18nBridge', () => ({
  BmsEditorI18nBridge: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  BmsPlayerI18nBridge: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
}));

vi.mock('../../../src/renderer/services/LocaleService', () => ({
  localeService: {
    waitReady: () => Promise.resolve(),
    change: vi.fn(),
    getCurrent: () => 'ko',
  },
}));

import { App } from '../../../src/renderer/App';
import { Editor } from '../../../src/renderer/routes/Editor';
import { useEditorStore } from '../../../src/renderer/stores/editorStore';

const FILE_A = { path: '/songs/a/a.bms', name: 'a.bms', folderPath: '/songs/a' };
const FILE_B = { path: '/songs/b/b.bms', name: 'b.bms', folderPath: '/songs/b' };

const CHARTS: Record<string, string> = {
  [FILE_A.path]: ['#PLAYER 1', '#TITLE chart-A', '#BPM 130', '#WAV01 a.wav', '#00111:0100', ''].join('\n'),
  [FILE_B.path]: ['#PLAYER 1', '#TITLE chart-B', '#BPM 150', '#WAV01 b.wav', '#00111:0001', ''].join('\n'),
};

type Listener = (...args: unknown[]) => unknown;
const listeners = new Map<string, Set<Listener>>();
const readBms = vi.fn(async (path: string) => new TextEncoder().encode(CHARTS[path]));
const saveBms = vi.fn(async (..._args: unknown[]) => true);
const openBmsFile = vi.fn(async () => null as string | null);
const confirmClose = vi.fn();

/** Deliver a main -> renderer message, like ipcRenderer does. */
async function emit(channel: string): Promise<void> {
  const subscribers = [...(listeners.get(channel) ?? [])];
  if (subscribers.length === 0) throw new Error(`nothing subscribed to ${channel}`);
  await act(async () => {
    for (const listener of subscribers) await listener();
  });
}

const storeTitle = () => useEditorStore.getState().savableChart()?.headers.title;

/** The unsaved edit: one note that is not in the file. */
const UNSAVED_BEAT = 8;
function editChart(): void {
  act(() => {
    useEditorStore.getState().addNote({
      beat: UNSAVED_BEAT, column: '1', noteType: 'playable', keysound: '01', measure: 2, fraction: 0, channel: '',
    } as never);
  });
}
const unsavedNote = () => useEditorStore.getState().notes.find((n) => n.beat === UNSAVED_BEAT);

/** Chart texts written to `path` through file.saveBms. */
function writesTo(path: string): string[] {
  return saveBms.mock.calls
    .filter(([p]) => p === path)
    .map(([, content]) => (typeof content === 'string' ? content : new TextDecoder().decode(content as Uint8Array)));
}

/** Session restore puts the app straight into the editor on chart A; then one unsaved edit. */
async function openEditorOnAWithUnsavedEdit(): Promise<void> {
  localStorage.setItem('bms-session', JSON.stringify({ lastRoute: 'editor', lastFile: FILE_A }));
  render(<App />);
  await waitFor(() => expect(storeTitle()).toBe('chart-A'));
  editChart();
  expect(useEditorStore.getState().hasUnsavedChanges).toBe(true);
  expect(unsavedNote()).toBeDefined();
}

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  readBms.mockClear();
  saveBms.mockClear();
  openBmsFile.mockReset();
  openBmsFile.mockResolvedValue(null);
  confirmClose.mockReset();
  useEditorStore.getState().reset();
  const none = vi.fn(async () => null);
  (window as unknown as { api: unknown }).api = {
    on: (channel: string, cb: Listener) => {
      let set = listeners.get(channel);
      if (!set) listeners.set(channel, (set = new Set()));
      set.add(cb);
      return () => { set.delete(cb); };
    },
    file: {
      readBms,
      readMeta: none,
      checkAutoSave: none,
      saveBms,
      saveMeta: vi.fn(async () => true),
      saveAs: none,
      writeAutoSave: vi.fn(async () => true),
      deleteAutoSave: vi.fn(async () => true),
      openBmsFile,
      openBmsFolder: none,
      listBmsFolder: vi.fn(async () => []),
      importKeysounds: vi.fn(async () => []),
    },
    app: { confirmClose },
  };
});

afterEach(() => {
  cleanup();
  useEditorStore.getState().reset();
  localStorage.clear();
  delete (window as unknown as { api?: unknown }).api;
});

describe('editor-io-2: File menu and the unsaved-changes guard', () => {
  it('control: closing the window with the unsaved edit asks first and keeps the edit', async () => {
    await openEditorOnAWithUnsavedEdit();

    await emit('app:closeRequested');

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(confirmClose).not.toHaveBeenCalled();
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(true);
    expect(unsavedNote()).toBeDefined();
  });

  it('C: the save of a leave dialog opened for chart A never writes chart B over A.bms', async () => {
    // What App does: it keeps guard().onSave in the leave dialog (navConfirm.onSave).
    let guard: NavigationGuard | null = null;
    const registerGuard = (g: NavigationGuard | null) => { if (g) guard = g; };
    const mount = (file: typeof FILE_A) => (
      <Editor key={file.path} file={file} onBack={() => {}} onOpenFile={() => {}} onRegisterGuard={registerGuard} />
    );

    const view = render(mount(FILE_A));
    await waitFor(() => expect(storeTitle()).toBe('chart-A'));
    editChart();
    await waitFor(() => expect(guard).not.toBeNull());
    const saveFromLeaveDialogOfA = guard!().onSave!;

    // File > Open picks chart B while that dialog is still open: App swaps the keyed editor.
    view.rerender(mount(FILE_B));
    await waitFor(() => expect(storeTitle()).toBe('chart-B'));

    // The user now clicks "save and leave" in the dialog that was opened for A.
    await act(async () => { await saveFromLeaveDialogOfA(); });

    expect(writesTo(FILE_A.path).filter((text) => text.includes('chart-B'))).toEqual([]);
  });
});
