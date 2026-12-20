// @vitest-environment node

/**
 * main-ipc-4: saving audio-slicer slices replaces WAV files that already exist
 * in the chart folder under the same name, without asking.
 *
 * Runs the real file:saveWavSlices handler against a folder in os.tmpdir().
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const mockHandlers = new Map<string, Function>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      mockHandlers.set(channel, handler);
    }),
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  BrowserWindow: { fromWebContents: vi.fn(() => ({ focus: vi.fn() })) },
}));

import { registerFileIpc } from '../../../src/main/ipc/file';

const fakeEvent = { sender: {} } as any;

function getHandler(channel: string): Function {
  const handler = mockHandlers.get(channel);
  if (!handler) throw new Error(`No handler for channel: ${channel}`);
  return handler;
}

/** One mono slice whose every sample has the given 16-bit value. */
function slice(filename: string, value: number, samples = 8) {
  return { filename, pcmData: new Float32Array(samples).fill(value), sampleRate: 44100, channels: 1 };
}

/** First PCM sample of a WAV written by the handler. */
function firstSample(path: string): number {
  return readFileSync(path).readInt16LE(44);
}

/** Resolved value, or null when the handler refused (a refusal is acceptable; a silent overwrite is not). */
async function saveSlices(dir: string, slices: ReturnType<typeof slice>[]): Promise<string[] | null> {
  try {
    return (await getHandler('file:saveWavSlices')(fakeEvent, dir, slices)) as string[];
  } catch {
    return null;
  }
}

let dir: string;

beforeEach(() => {
  mockHandlers.clear();
  registerFileIpc();
  dir = mkdtempSync(join(tmpdir(), 'adv-main-ipc-4-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('main-ipc-4: file:saveWavSlices and existing files', () => {
  it('leaves a keysound that is already in the chart folder untouched', async () => {
    // The chart already uses bass_001.wav; the user slices another "bass.wav".
    const existing = join(dir, 'bass_001.wav');
    const original = Buffer.from('ORIGINAL KEYSOUND BYTES');
    writeFileSync(existing, original);

    const saved = await saveSlices(dir, [slice('bass_001.wav', 0.5)]);

    expect(readFileSync(existing).equals(original)).toBe(true);
    // When the save went through, the returned name is where the new audio is.
    if (saved) {
      expect(saved).toHaveLength(1);
      expect(saved[0].toLowerCase()).not.toBe('bass_001.wav');
      expect(existsSync(join(dir, saved[0]))).toBe(true);
      expect(firstSample(join(dir, saved[0]))).toBe(Math.round(0.5 * 0x7fff));
    }
  });

  it('a second slicing run does not replace the slices of the first one', async () => {
    // AudioSlicer names slices `${prefix}_${NNN}.wav` from 001 every time, and
    // "드럼.wav" / "베이스.wav" both give the prefix "_" → "__001.wav".
    const first = await saveSlices(dir, [slice('__001.wav', 0.25), slice('__002.wav', 0.25)]);
    expect(first).toEqual(['__001.wav', '__002.wav']);
    const drum1 = readFileSync(join(dir, '__001.wav'));
    const drum2 = readFileSync(join(dir, '__002.wav'));

    const second = await saveSlices(dir, [slice('__001.wav', -0.75), slice('__002.wav', -0.75)]);

    // #WAV definitions made after the first run still point at the first audio.
    expect(readFileSync(join(dir, '__001.wav')).equals(drum1)).toBe(true);
    expect(readFileSync(join(dir, '__002.wav')).equals(drum2)).toBe(true);
    if (second) {
      for (const name of second) {
        expect(firstSample(join(dir, name))).toBe(Math.round(-0.75 * 0x8000));
      }
    }
  });
});
