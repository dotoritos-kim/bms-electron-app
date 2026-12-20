/**
 * editor-keys-1: while a full-screen overlay / modal is open over the editor,
 * Delete still deletes the selected notes hidden behind it (and
 * PageUp/PageDown/Home/End still scroll the hidden chart).
 *
 * Editor.tsx drops every chart shortcut but Escape while
 * `activeOverlay !== null || activeModal !== null` (Editor.tsx:1155), but
 * NoteChartEditor registers its own window keydown listeners for Delete
 * (NoteChartEditor.tsx:1122-1132) and navigation keys (316-338) that only
 * check isEditableEventTarget, so they bypass that guard.
 *
 * The real Editor and the real NoteChartEditor are mounted; only the
 * react-three-fiber Canvas (WebGL) and the heavy side panels / audio are
 * stand-ins.
 */
import React from 'react';
import { render, act, waitFor, cleanup, fireEvent, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ diffOpen: false }));

vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  // No WebGL in jsdom: the canvas body is not rendered. The window key
  // listeners under test live in the outer NoteChartEditor component.
  return { ...actual, Canvas: () => null };
});

vi.mock('@rhythm-archive/bms-editor', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Stub = () => null;
  return {
    ...actual,
    // NoteChartEditor is intentionally the real component.
    EditorToolbar: Stub,
    // The context menu wraps the canvas: render its children.
    EditorContextMenu: ({ children }: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    NoteInfoPanel: Stub,
    KeysoundPanel: Stub,
    HeaderEditorPanel: Stub,
    Minimap: Stub,
    StatusBar: Stub,
    NoteSearchDialog: Stub,
    BmsChartDiff: () => {
      h.diffOpen = true;
      return null;
    },
  };
});

vi.mock('@rhythm-archive/bms-player', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  class SilentAudioPreloader {
    context = { currentTime: 0, state: 'running' };
    async loadAll() {}
    async decodeAll() {}
    async initAudioWorklet() {}
    primeWorklet() {
      return Promise.resolve();
    }
    setMasterVolume() {}
    setPlaybackRate() {}
    releaseAllResources() {}
    abort() {}
    stopAudio() {}
    stopAllAudio() {}
    getAudioDuration() {
      return 1;
    }
    playAudioSync() {
      return null;
    }
  }
  return { ...actual, AudioPreloader: SilentAudioPreloader };
});

vi.mock('../../../src/renderer/workers/audioScheduler.worker?worker', () => ({
  default: class {
    onmessage: unknown = null;
    postMessage() {}
    terminate() {}
    addEventListener() {}
    removeEventListener() {}
  },
}));

vi.mock('../../../src/renderer/routes/Player', () => ({ Player: () => null }));
vi.mock('../../../src/renderer/components/LanguageSwitcher', () => ({ LanguageSwitcher: () => null }));

import { Editor } from '../../../src/renderer/routes/Editor';
import { useEditorStore } from '../../../src/renderer/stores/editorStore';

const BMS = ['#PLAYER 1', '#TITLE t', '#BPM 120', '#WAV01 kick.wav', '#00111:01010101', '#00811:01', ''].join('\n');
const FILE = { path: '/songs/pack/chart.bms', name: 'chart.bms', folderPath: '/songs/pack' };

beforeEach(() => {
  h.diffOpen = false;
  localStorage.clear();
  useEditorStore.getState().reset();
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
    on: vi.fn(() => () => {}),
  };
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { api?: unknown }).api;
});

describe('editor-keys-1: chart keys do not leak through an open overlay', () => {
  it('Delete with the chart diff overlay open does not delete the hidden selected notes', async () => {
    render(<Editor file={FILE} onBack={() => {}} onOpenFile={() => {}} onRegisterGuard={() => {}} />);
    await waitFor(() => expect(useEditorStore.getState().savableChart()).toBeTruthy());

    const noteCount = useEditorStore.getState().notes.length;
    expect(noteCount).toBeGreaterThan(0);

    act(() => useEditorStore.getState().selectAll());
    expect(useEditorStore.getState().selectedNotes.size).toBeGreaterThan(0);
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(false);

    // Open the full-screen chart diff overlay.
    fireEvent.click(screen.getByTestId('diff-btn'));
    await waitFor(() => expect(h.diffOpen).toBe(true));

    // Press Delete on a (non-editable) control inside the overlay.
    const closeBtn = screen.getByText((_, el) => el?.tagName === 'BUTTON' && !!el.closest('.fixed.inset-0'));
    act(() => {
      fireEvent.keyDown(closeBtn, { key: 'Delete', code: 'Delete' });
    });

    expect(useEditorStore.getState().notes.length).toBe(noteCount);
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(false);
  });
});
