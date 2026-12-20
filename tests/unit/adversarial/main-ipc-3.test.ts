// @vitest-environment node

/**
 * main-ipc-3: a .bmson chart (JSON) is accepted as a BMS chart, reads as an
 * empty chart, and one save replaces the JSON with BMS text.
 *
 * Drives the same steps the app runs on "open → Ctrl+S" against a real file in
 * os.tmpdir(): file:readBms → BMSParser → BMSWriter → file:saveBms.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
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

import { BMSParser, BMSWriter } from '@rhythm-archive/bms-core';
import { registerFileIpc } from '../../../src/main/ipc/file';

const fakeEvent = { sender: {} } as any;

function getHandler(channel: string): Function {
  const handler = mockHandlers.get(channel);
  if (!handler) throw new Error(`No handler for channel: ${channel}`);
  return handler;
}

/** A small but real bmson 1.0.0 document (pretty-printed, as most are). */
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

let dir: string;
let chartPath: string;

beforeEach(() => {
  mockHandlers.clear();
  registerFileIpc();
  dir = mkdtempSync(join(tmpdir(), 'adv-main-ipc-3-'));
  chartPath = join(dir, 'chart.bmson');
  writeFileSync(chartPath, BMSON, 'utf-8');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('main-ipc-3: .bmson opened as a BMS chart', () => {
  it('open → save never replaces the bmson JSON with BMS text', async () => {
    // Open: what useLocalBmsFile.load + the editor's initFromChart do.
    let bmsText: string | null = null;
    try {
      const bytes = (await getHandler('file:readBms')(fakeEvent, chartPath)) as Uint8Array;
      const parser = new BMSParser();
      const chart = parser.compileString(await parser.readBuffer(bytes));
      // Save: what Editor.handleSave sends to file:saveBms.
      bmsText = new BMSWriter({ lnMode: 'channel' }).write(BMSWriter.fromBMSChart(chart));
    } catch {
      // Opening was refused: there is nothing the editor could save.
    }
    if (bmsText !== null) {
      // A refusal (rejection) is a correct outcome; a write is not.
      await getHandler('file:saveBms')(fakeEvent, chartPath, bmsText).catch(() => undefined);
    }

    const onDisk = readFileSync(chartPath, 'utf-8');
    expect(onDisk).toBe(BMSON);
  });

  it('file:saveBms refuses a .bmson target (the writer only produces BMS text)', async () => {
    await expect(
      getHandler('file:saveBms')(fakeEvent, chartPath, '#PLAYER 1\n#BPM 130\n'),
    ).rejects.toThrow();
    expect(readFileSync(chartPath, 'utf-8')).toBe(BMSON);
  });
});
