/**
 * editor-io-3: a .bmson chart (JSON) opens as an empty BMS chart, and Ctrl+S
 * then replaces the JSON with BMS text.
 *
 * `useLocalBmsFile.load` hands whatever it read to `BMSParser.compileString`.
 * The compiler only looks at lines starting with '#', so a bmson document
 * yields no headers and no notes and no error. The Editor shows that as a
 * normal (empty) chart and `handleSave` writes `#PLAYER ...` text to the same
 * .bmson path (file:saveBms accepts the extension).
 *
 * Pinned here, on the renderer side:
 *  1. the loader never reports a bmson document as a silently empty chart
 *     (either an error, or the notes that are really in it);
 *  2. with the real Editor mounted on a .bmson file, Ctrl+S never sends BMS
 *     text to that path.
 *
 * The real Editor is mounted; only the WebGL canvas / panels of bms-editor,
 * the play-test Player and the audio worker are replaced by stand-ins.
 */
import React from 'react';
import { render, renderHook, act, waitFor, cleanup } from '@testing-library/react';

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

import { Editor } from '../../../src/renderer/routes/Editor';
import { useLocalBmsFile } from '../../../src/renderer/hooks/useLocalBmsFile';

/** A small but real bmson 1.0.0 document: three playable notes. */
const BMSON = JSON.stringify(
  {
    version: '1.0.0',
    info: { title: 'Adversarial', artist: 'nobody', init_bpm: 150, resolution: 240, mode_hint: 'beat-7k' },
    lines: [{ y: 0 }, { y: 960 }],
    sound_channels: [
      { name: 'kick.wav', notes: [{ x: 1, y: 0, l: 0, c: false }, { x: 3, y: 240, l: 0, c: false }] },
      { name: 'snare.wav', notes: [{ x: 5, y: 480, l: 0, c: false }] },
    ],
  },
  null,
  2,
);
const BMSON_NOTE_COUNT = 3;

const FOLDER = '/songs/pack';
const FILE = { path: `${FOLDER}/chart.bmson`, name: 'chart.bmson', folderPath: FOLDER };

const saveBms = vi.fn(async (..._args: unknown[]) => true);

beforeEach(() => {
  saveBms.mockClear();
  localStorage.clear();
  const noop = vi.fn(async () => null);
  (window as unknown as { api: unknown }).api = {
    file: {
      readBms: vi.fn(async () => new TextEncoder().encode(BMSON)),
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
    on: vi.fn(() => () => {}),
  };
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { api?: unknown }).api;
});

function contentText(content: unknown): string {
  return typeof content === 'string' ? content : new TextDecoder().decode(content as Uint8Array);
}

describe('editor-io-3: .bmson opened in the editor', () => {
  it('the loader does not report a bmson document as an empty chart without an error', async () => {
    const { result } = renderHook(() => useLocalBmsFile());

    await act(async () => {
      await result.current.load(FILE.path);
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const { chart, error } = result.current;
    const refused = error !== null && chart === null;
    const reallyRead = chart !== null && chart.notes.filter((n) => n.column).length === BMSON_NOTE_COUNT;
    // Today: error === null and chart.notes.length === 0 (JSON has no '#' lines).
    expect({ refused, reallyRead, error, notes: chart?.notes.length ?? null }).toSatisfy(
      (s: { refused: boolean; reallyRead: boolean }) => s.refused || s.reallyRead,
    );
  });

  it('Ctrl+S on an opened .bmson never sends BMS text to that path', async () => {
    const readBms = (window as unknown as { api: { file: { readBms: ReturnType<typeof vi.fn> } } }).api.file.readBms;
    const { container } = render(
      <Editor file={FILE} onBack={() => {}} onOpenFile={() => {}} onRegisterGuard={() => {}} />,
    );

    // Loading finished one way or the other: spinner gone after the file was read.
    await waitFor(() => expect(readBms).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector('.animate-spin')).toBeNull());
    // Give the editor's "initialise from chart" effect (two macrotask yields) time to commit.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
    });

    const bmsTextWrites = saveBms.mock.calls.filter(
      ([path, content]) => String(path).toLowerCase().endsWith('.bmson') && /^\s*[#*]/.test(contentText(content)),
    );
    // Today: one call whose content starts with "*---------------------- HEADER FIELD"
    // (an empty BMS chart) — the JSON chart is gone, even without a single edit.
    expect(bmsTextWrites.map(([path, content]) => [path, contentText(content).slice(0, 40)])).toEqual([]);
  });
});
