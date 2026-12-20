/**
 * editor-io-5: chart-editing shortcuts keep running behind the "unsaved
 * changes" dialogs and the BPM / STOP / time-signature input dialog.
 *
 * The Editor's window-level keydown handler only stands down for its own
 * local `activeModal` / `activeOverlay` state (Editor.tsx, "A full-screen
 * overlay ... or a modal owns the keyboard"). Three modal dialogs are not
 * part of that state:
 *   - the back confirmation        (store.showBackConfirm)
 *   - the BPM/STOP/time-sig input  (store.inputDialog)
 *   - the leave / quit confirmation rendered by App (navConfirm)
 * AccessibleDialog stops only Escape, so with one of them open and the focus
 * on one of its buttons, Delete / arrows / L / Ctrl+A ... still edit the
 * chart behind the backdrop, and "save and leave" then writes that result.
 * Space is swallowed too (preventDefault + play toggle) instead of pressing
 * the focused button.
 *
 * Pinned: while one of these dialogs is open, a key pressed on one of its
 * buttons changes nothing in the chart and is left to the browser.
 * Controls pin what must stay: shortcuts work with no dialog open, and a
 * modal the handler already knows about keeps blocking them.
 *
 * The real Editor (and, for the quit case, the real App) is mounted; only the
 * WebGL canvas / panels of bms-editor, the play-test Player, the audio worker
 * and the app shell (Layout, Home, locale boot) are replaced by stand-ins.
 */
import React from 'react';
import { render, act, waitFor, cleanup, fireEvent } from '@testing-library/react';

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

// App shell stand-ins (used by the leave / quit confirmation case only).
vi.mock('../../../src/renderer/routes/Home', () => ({ Home: () => null }));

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

import { Editor } from '../../../src/renderer/routes/Editor';
import { App } from '../../../src/renderer/App';
import { useEditorStore } from '../../../src/renderer/stores/editorStore';

// Four notes on key 1, one per beat of measure 1; no #WAV, so audio never loads.
const BMS = ['#PLAYER 1', '#TITLE t', '#BPM 120', '#00111:01010101', ''].join('\n');
const FILE = { path: '/songs/pack/chart.bms', name: 'chart.bms', folderPath: '/songs/pack' };

type Listener = (...args: unknown[]) => unknown;
const listeners = new Map<string, Listener>();

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  const noop = vi.fn(async () => null);
  (window as unknown as { api: unknown }).api = {
    file: {
      readBms: vi.fn(async () => new TextEncoder().encode(BMS)),
      readMeta: noop,
      checkAutoSave: noop,
      saveAs: noop,
      saveMeta: vi.fn(async () => true),
      saveBms: vi.fn(async () => true),
      writeAutoSave: vi.fn(async () => true),
      deleteAutoSave: vi.fn(async () => true),
      openBmsFile: noop,
      importKeysounds: vi.fn(async () => []),
    },
    app: { confirmClose: vi.fn() },
    on: (channel: string, cb: Listener) => {
      listeners.set(channel, cb);
      return () => listeners.delete(channel);
    },
  };
});

afterEach(() => {
  cleanup();
  act(() => {
    useEditorStore.getState().setShowBackConfirm(false);
    useEditorStore.getState().setInputDialog(null);
  });
  localStorage.clear();
  delete (window as unknown as { api?: unknown }).api;
});

const state = () => useEditorStore.getState();

/** What a save would write for each note: position, lane, long-note end. */
const chartSnapshot = () =>
  state().notes
    .map((n) => ({ id: n.id, tick: n.tick, column: n.column, endTick: n.endTick, bgmChannel: n.bgmChannel }))
    .sort((a, b) => a.id.localeCompare(b.id));

function openDialogs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'));
}

async function theOpenDialog(): Promise<HTMLElement> {
  await waitFor(() => expect(openDialogs()).toHaveLength(1));
  return openDialogs()[0];
}

/** A key pressed while `target` has the focus. Returns false when the page called preventDefault. */
function press(target: HTMLElement, init: KeyboardEventInit): boolean {
  target.focus();
  let notPrevented = true;
  act(() => { notPrevented = fireEvent.keyDown(target, init); });
  return notPrevented;
}

/**
 * Waits for the chart, selects its first note and nudges it one grid step up
 * with the keyboard: the chart is now dirty the way a user makes it dirty,
 * and the note is still selected.
 */
async function editWithSelection(): Promise<void> {
  await waitFor(() => expect(state().notes.length).toBe(4));
  // Let the load effects (sidecar, autosave check) settle.
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });

  const first = [...state().notes].sort((a, b) => a.tick - b.tick)[0];
  act(() => { state().selectNotes([first.id]); });
  const before = chartSnapshot();
  press(document.body, { key: 'ArrowUp' });
  // Control: with no dialog open the shortcut does edit the chart.
  expect(chartSnapshot()).not.toEqual(before);
  expect(state().hasUnsavedChanges).toBe(true);
  expect(state().selectedNotes.size).toBe(1);
}

async function mountEditor(): Promise<HTMLElement> {
  const { container } = render(<Editor file={FILE} onBack={() => {}} onOpenFile={() => {}} onRegisterGuard={() => {}} />);
  await editWithSelection();
  return container;
}

/** Header "back" button with unsaved changes: the save / discard / cancel dialog. */
async function openBackConfirm(container: HTMLElement): Promise<HTMLButtonElement> {
  const back = container.querySelector('[data-testid="back-btn"]') as HTMLButtonElement;
  expect(back).toBeTruthy();
  act(() => { fireEvent.click(back); });
  expect(state().showBackConfirm).toBe(true);
  const dialog = await theOpenDialog();
  // AccessibleDialog moves the focus to the first button (cancel).
  const firstButton = dialog.querySelector('button') as HTMLButtonElement;
  expect(firstButton).toBeTruthy();
  return firstButton;
}

describe('editor-io-5: edit shortcuts behind confirmation / input dialogs', () => {
  it('control: with no dialog open, Delete removes the selected note', async () => {
    await mountEditor();
    press(document.body, { key: 'Delete' });
    expect(state().notes.length).toBe(3);
  });

  it('control: a modal the handler knows (insert measure) already blocks Delete', async () => {
    await mountEditor();
    press(document.body, { key: 'I', ctrlKey: true, shiftKey: true });
    const dialog = await theOpenDialog();
    const before = chartSnapshot();

    press(dialog.querySelector('button') as HTMLButtonElement, { key: 'Delete' });

    expect(chartSnapshot()).toEqual(before);
  });

  it.each([
    ['Delete', { key: 'Delete' }],
    ['ArrowRight', { key: 'ArrowRight' }],
    ['ArrowUp', { key: 'ArrowUp' }],
    ['L (long note)', { key: 'l' }],
    ['Ctrl+Z (undo)', { key: 'z', ctrlKey: true }],
  ] as Array<[string, KeyboardEventInit]>)(
    'back confirmation open: %s on its focused button does not edit the chart',
    async (_name, key) => {
      const container = await mountEditor();
      const cancel = await openBackConfirm(container);
      const before = chartSnapshot();

      press(cancel, key);

      // Today: the selected note is deleted / moved / turned into a long note / un-moved.
      expect(chartSnapshot()).toEqual(before);
    },
  );

  it('back confirmation open: Ctrl+A then Delete does not empty the chart', async () => {
    const container = await mountEditor();
    const cancel = await openBackConfirm(container);

    press(cancel, { key: 'a', ctrlKey: true });
    press(cancel, { key: 'Delete' });

    // Today: 0 notes left behind the dialog; "save and leave" would write that.
    expect(state().notes.length).toBe(4);
  });

  it('back confirmation open: Space is left to the focused button (not swallowed)', async () => {
    const container = await mountEditor();
    const cancel = await openBackConfirm(container);

    const notPrevented = press(cancel, { key: ' ', code: 'Space' });

    // Today: the play/pause shortcut takes it and calls preventDefault, so the
    // button is never activated.
    expect(notPrevented).toBe(true);
  });

  it('BPM input dialog open: Delete on its cancel button does not delete notes', async () => {
    await mountEditor();
    act(() => { state().setInputDialog({ type: 'bpm-add', defaultValue: '120', beat: 0 }); });
    const dialog = await theOpenDialog();
    const cancel = dialog.querySelector('button[type="button"]') as HTMLButtonElement;
    expect(cancel).toBeTruthy();
    const before = chartSnapshot();

    press(cancel, { key: 'Delete' });

    expect(chartSnapshot()).toEqual(before);
  });

  it('quit confirmation (App) open: Delete on its focused button does not delete notes', async () => {
    localStorage.setItem('bms-session', JSON.stringify({ lastRoute: 'editor', lastFile: FILE }));
    render(<App />);
    await editWithSelection();

    // Window close with unsaved edits: App shows its own leave / quit dialog.
    const closeRequested = listeners.get('app:closeRequested');
    expect(closeRequested).toBeTypeOf('function');
    await act(async () => { await closeRequested!(); });
    const dialog = await theOpenDialog();
    const before = chartSnapshot();

    press(dialog.querySelector('button') as HTMLButtonElement, { key: 'Delete' });

    expect(chartSnapshot()).toEqual(before);
  });
});
