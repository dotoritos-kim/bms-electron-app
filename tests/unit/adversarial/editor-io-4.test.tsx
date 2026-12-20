/**
 * editor-io-4: text typed into a chart-info field is not part of the chart
 * until the field loses focus, but Save and the close guard do not know that.
 *
 * HeaderEditorPanel's text inputs are uncontrolled (`defaultValue`) and commit
 * on blur / Enter. Editor's Ctrl+S handler runs "even in input fields", yet it
 * writes `store.savableChart()` as it is: the value on screen is left out, the
 * "saved" toast shows and `hasUnsavedChanges` goes false. Closing the window
 * (title bar X / Alt+F4 do not blur a DOM element) then finds no navigation
 * guard and the typed value is gone.
 *
 * Pinned here:
 *  1. Ctrl+S with the caret still in #TITLE writes the title the field shows;
 *  2. a window-close request while a typed, uncommitted value is on screen
 *     does not close the window without asking.
 *
 * The real App, Editor and HeaderEditorPanel are mounted; the WebGL canvas and
 * the other bms-editor panels, Layout, Home, Player and the audio worker are
 * replaced by stand-ins.
 */
import React from 'react';
import { render, screen, act, waitFor, cleanup, fireEvent } from '@testing-library/react';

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
    Minimap: Stub,
    StatusBar: Stub,
    NoteSearchDialog: Stub,
    BmsChartDiff: Stub,
  };
});

vi.mock('../../../src/renderer/routes/Home', () => ({ Home: () => null }));
vi.mock('../../../src/renderer/routes/Player', () => ({ Player: () => null }));
vi.mock('../../../src/renderer/components/Layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
}));
vi.mock('../../../src/renderer/components/LanguageSwitcher', () => ({ LanguageSwitcher: () => null }));
vi.mock('../../../src/renderer/services/LocaleService', () => ({
  localeService: { waitReady: () => Promise.resolve(), change: vi.fn(), getCurrent: () => 'ko' },
}));
vi.mock('../../../src/renderer/workers/audioScheduler.worker?worker', () => ({
  default: class {
    postMessage() {}
    terminate() {}
    addEventListener() {}
    removeEventListener() {}
  },
}));

import { App } from '../../../src/renderer/App';
import { useEditorStore } from '../../../src/renderer/stores/editorStore';

const BMS = ['#PLAYER 1', '#TITLE Old Title', '#ARTIST someone', '#BPM 130', '#WAV01 k.wav', '#00111:0100', ''].join('\n');

const FOLDER = '/songs/pack';
const FILE = { path: `${FOLDER}/chart.bms`, name: 'chart.bms', folderPath: FOLDER };

type Listener = (...args: unknown[]) => unknown;
const listeners = new Map<string, Listener>();
const saveBms = vi.fn(async (..._args: unknown[]) => true);
const confirmClose = vi.fn(async () => true);

function contentText(content: unknown): string {
  return typeof content === 'string' ? content : new TextDecoder().decode(content as Uint8Array);
}

async function emit(channel: string): Promise<void> {
  const listener = listeners.get(channel);
  if (!listener) throw new Error(`App did not subscribe to ${channel}`);
  await act(async () => {
    await listener();
  });
}

/** Mounts the app on the chart and returns the #TITLE field once the chart is in the store. */
async function openEditorAndGetTitleField(): Promise<HTMLInputElement> {
  render(<App />);
  await waitFor(() => expect(useEditorStore.getState().savableChart()).toBeTruthy());
  const input = (await screen.findByPlaceholderText('Title')) as HTMLInputElement;
  expect(input.value).toBe('Old Title');
  return input;
}

/** What typing does: the caret is in the field and the DOM value changes; no blur, no Enter. */
function typeWithoutLeaving(input: HTMLInputElement, value: string): void {
  act(() => {
    input.focus();
  });
  fireEvent.change(input, { target: { value } });
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe(value);
}

beforeEach(() => {
  listeners.clear();
  saveBms.mockClear();
  confirmClose.mockClear();
  localStorage.clear();
  // Session restore puts the app straight into the editor on FILE.
  localStorage.setItem('bms-session', JSON.stringify({ lastRoute: 'editor', lastFile: FILE }));
  const noop = vi.fn(async () => null);
  (window as unknown as { api: unknown }).api = {
    on: (channel: string, cb: Listener) => {
      listeners.set(channel, cb);
      return () => listeners.delete(channel);
    },
    app: { confirmClose },
    file: {
      readBms: vi.fn(async () => new TextEncoder().encode(BMS)),
      readMeta: noop,
      checkAutoSave: noop,
      saveAs: noop,
      saveMeta: vi.fn(async () => true),
      saveBms,
      writeAutoSave: vi.fn(async () => true),
      deleteAutoSave: vi.fn(async () => true),
      openBmsFile: noop,
      importKeysounds: vi.fn(async () => []),
    },
  };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { api?: unknown }).api;
});

describe('editor-io-4: a typed but uncommitted chart-info value', () => {
  it('Ctrl+S with the caret still in #TITLE saves the title shown in the field', async () => {
    const input = await openEditorAndGetTitleField();
    typeWithoutLeaving(input, 'New Title');

    // Ctrl+S pressed inside the field (the event bubbles to the editor's window listener).
    await act(async () => {
      fireEvent.keyDown(input, { key: 's', ctrlKey: true });
    });
    await waitFor(() => expect(saveBms).toHaveBeenCalledTimes(1));

    const written = contentText(saveBms.mock.calls[0][1]);
    const titleLine = written.split(/\r?\n/).find((l) => /^#TITLE\b/i.test(l));
    // Today: "#TITLE Old Title" is written while the field shows "New Title".
    expect(titleLine).toBe('#TITLE New Title');
  });

  it('closing the window while a typed value is still uncommitted asks first', async () => {
    const input = await openEditorAndGetTitleField();
    typeWithoutLeaving(input, 'New Title');

    // Title bar X / Alt+F4: main asks the renderer; no DOM blur happens first.
    await emit('app:closeRequested');

    // Today: no guard is registered (hasUnsavedChanges is false), so the
    // window closes at once and "New Title" is lost.
    expect(confirmClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeInTheDocument();
  });
});
