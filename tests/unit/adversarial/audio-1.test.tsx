/**
 * audio-1: the audio slicer replaces keysound files that are already in the
 * chart folder, without asking.
 *
 * AudioSlicer names its files `${prefix}_${NNN}.wav`, where the prefix is the
 * source name with every non-ASCII run folded to "_" and cut at 24 characters,
 * and the main process writes them with a plain writeFile. So a second slicing
 * run (another source whose prefix is the same, or the same source again) lands
 * on the files of the first run, and the #WAV ids created by the first run now
 * play the audio of the second one.
 *
 * End to end: the real AudioSlicer component is driven through its buttons and
 * wired to the real `file:saveWavSlices` handler, writing into os.tmpdir().
 * What is pinned is the outcome, not how it is reached: every file a #WAV
 * definition was created for keeps its audio, and each run's definitions point
 * at that run's audio. (A run that refuses to save is fine; a silent overwrite
 * is not.)
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import i18next from 'i18next';

const mockHandlers = new Map<string, Function>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      mockHandlers.set(channel, handler);
    }),
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  BrowserWindow: { fromWebContents: vi.fn(() => ({ focus: vi.fn() })) },
  app: { getLocale: () => 'ko' },
}));

import { registerFileIpc } from '../../../src/main/ipc/file';
import { AudioSlicer } from '../../../src/renderer/components/AudioSlicer';

const SAMPLE_RATE = 1000;
const LENGTH = 2000; // 2 s
/** A sample well past the 2 ms fade-in of a slice. */
const PROBE_SAMPLE = 100;

/**
 * Audio the next "decode" produces: a quiet lead-in (value / 10) for 0.5 s,
 * then a hit at `value`. Auto-detect puts one marker on the hit, so every run
 * saves two slices, and every sample of a run has the sign of its `value`.
 */
let nextValue = 0;

class FakeAudioContext {
  decodeAudioData(): Promise<unknown> {
    const data = new Float32Array(LENGTH).fill(nextValue);
    data.fill(nextValue / 10, 0, LENGTH / 4);
    return Promise.resolve({
      sampleRate: SAMPLE_RATE,
      numberOfChannels: 1,
      length: LENGTH,
      duration: LENGTH / SAMPLE_RATE,
      getChannelData: () => data,
    });
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

const label = (key: string) => i18next.t(`audioSlicer.${key}`);
/** 16-bit value the main process writes for a float sample. */
const int16 = (v: number) => {
  const f = Math.fround(v);
  return Math.round(f < 0 ? f * 0x8000 : f * 0x7fff);
};
const probe = (path: string) => readFileSync(path).readInt16LE(44 + PROBE_SAMPLE * 2);
/** Every file of these definitions holds audio decoded with `value` (lead-in or hit). */
function expectAudioOf(defs: Record<string, string>, value: number): void {
  const files = Object.values(defs);
  expect(files.length).toBe(2);
  const probes = files.map((f) => probe(join(dir, f))).sort((a, b) => a - b);
  expect(probes).toEqual([int16(value / 10), int16(value)].sort((a, b) => a - b));
}

let dir: string;
let sourcePath = '';

/**
 * Open `source` in the slicer, auto-detect markers, press "slice & save".
 * Returns the #WAV definitions handed to the editor (null when the save was refused).
 */
async function sliceAndSave(source: string, value: number, usedWavIds: Set<string>): Promise<Record<string, string> | null> {
  sourcePath = join(tmpdir(), 'somewhere-else', source);
  nextValue = value;
  const onSlicesCreated = vi.fn();
  const onError = vi.fn();
  const view = render(
    <AudioSlicer
      open
      onClose={() => {}}
      bmsFilePath={join(dir, 'chart.bms')}
      usedWavIds={usedWavIds}
      onSlicesCreated={onSlicesCreated}
      onError={onError}
    />,
  );
  fireEvent.click(screen.getByText(label('openButton')));
  fireEvent.click(await screen.findByText(label('autoDetectButton')));
  const save = screen.getByText(label('sliceAndSaveButton')).closest('button')!;
  await waitFor(() => expect(save).not.toBeDisabled());
  fireEvent.click(save);
  await waitFor(() => expect(onSlicesCreated.mock.calls.length + onError.mock.calls.length).toBe(1));
  view.unmount();
  return onSlicesCreated.mock.calls.length === 1 ? (onSlicesCreated.mock.calls[0][0] as Record<string, string>) : null;
}

beforeEach(() => {
  mockHandlers.clear();
  registerFileIpc();
  dir = mkdtempSync(join(tmpdir(), 'adv-audio-1-'));
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const saveWavSlices = mockHandlers.get('file:saveWavSlices')!;
  (window as unknown as { api: unknown }).api = {
    file: {
      openAudioFile: async () => sourcePath,
      saveWavSlices: (bmsDir: string, slices: unknown) => saveWavSlices({ sender: {} }, bmsDir, slices),
    },
    audio: { readFile: async () => new ArrayBuffer(8) },
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (window as unknown as { api?: unknown }).api;
  rmSync(dir, { recursive: true, force: true });
});

describe('audio-1: slicing again keeps the keysounds that already exist', () => {
  it('control: one run writes its audio and reports where it is', async () => {
    const defs = await sliceAndSave('loop.wav', 0.25, new Set(['01']));

    expect(defs).not.toBeNull();
    expectAudioOf(defs!, 0.25);
    expect(Object.keys(defs!)).not.toContain('01');
  });

  it.each([
    ['two sources with non-ASCII names', '드럼.wav', '베이스.wav'],
    ['two sources whose first 24 characters are the same', 'very_long_source_name_take_01.wav', 'very_long_source_name_take_02.wav'],
    ['the same source name sliced a second time', 'loop.wav', 'loop.wav'],
  ])('%s: the first run keeps its audio', async (_case, firstSource, secondSource) => {
    const used = new Set(['01']);
    const first = await sliceAndSave(firstSource, 0.25, used);
    expect(first).not.toBeNull();
    const firstFiles = Object.values(first!);
    const before = new Map(firstFiles.map((f) => [f, readFileSync(join(dir, f))]));
    expectAudioOf(first!, 0.25);

    // The editor now knows the new ids (Editor passes Object.keys(keysoundRecord)).
    for (const id of Object.keys(first!)) used.add(id);
    const second = await sliceAndSave(secondSource, -0.5, used);

    // #WAV definitions of the first run still play the first source.
    for (const f of firstFiles) {
      expect(existsSync(join(dir, f))).toBe(true);
      expect(readFileSync(join(dir, f)).equals(before.get(f)!)).toBe(true);
    }
    // ... and those of the second run play the second source.
    if (second) expectAudioOf(second, -0.5);
  });

  it('a keysound that was already in the chart folder is left alone', async () => {
    // The chart already uses loop_001.wav (#WAV01); the user slices "loop.wav".
    const existing = join(dir, 'loop_001.wav');
    const original = Buffer.from('ORIGINAL KEYSOUND BYTES');
    writeFileSync(existing, original);

    const defs = await sliceAndSave('loop.wav', 0.25, new Set(['01']));

    expect(readFileSync(existing).equals(original)).toBe(true);
    if (defs) expectAudioOf(defs, 0.25);
  });
});
