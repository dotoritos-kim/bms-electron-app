import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import i18next from 'i18next';
import { AudioSlicer } from '../../../src/renderer/components/AudioSlicer';

const SAMPLE_RATE = 1000;
const LENGTH = 2000; // 2 s: quiet 0.5 s lead-in, then a hit -> auto-detect finds one marker near 0.5 s

let failDecode = false;
class FakeAudioContext {
  decodeAudioData(): Promise<unknown> {
    if (failDecode) return Promise.reject(new Error('bad file'));
    const data = new Float32Array(LENGTH).fill(0.8);
    data.fill(0.01, 0, LENGTH / 4);
    return Promise.resolve({
      sampleRate: SAMPLE_RATE, numberOfChannels: 1, length: LENGTH, duration: LENGTH / SAMPLE_RATE,
      getChannelData: () => data,
    });
  }
  close(): Promise<void> { return Promise.resolve(); }
}

const L = (key: string, opts?: Record<string, unknown>) => i18next.t(`audioSlicer.${key}`, opts);
const btn = (key: string) => screen.getByText(L(key)).closest('button')!;
const summary = (n: number) => L('markerCountSummary', { markerCount: n, sliceCount: n + 1 });

function renderSlicer(extra: Partial<React.ComponentProps<typeof AudioSlicer>> = {}) {
  const props = {
    open: true, onClose: vi.fn(), bmsFilePath: 'C:/x/chart.bms', usedWavIds: new Set<string>(),
    onSlicesCreated: vi.fn(), onError: vi.fn(), ...extra,
  };
  render(<AudioSlicer {...props} />);
  return props;
}

async function loadAndDetect() {
  fireEvent.click(screen.getByText(L('openButton')));
  fireEvent.click(await screen.findByText(L('autoDetectButton')));
  await screen.findByText(summary(1));
}

beforeEach(() => {
  failDecode = false;
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(
    { left: 0, top: 0, width: 1000, height: 100, right: 1000, bottom: 100, x: 0, y: 0, toJSON: () => ({}) } as DOMRect,
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  (window as unknown as { api: unknown }).api = {
    file: { openAudioFile: vi.fn(async () => 'C:/x/loop.wav'), saveWavSlices: vi.fn(async () => []) },
    audio: { readFile: async () => new ArrayBuffer(8) },
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AudioSlicer UX', () => {
  it('clearing markers is undoable via the Undo button', async () => {
    renderSlicer();
    await loadAndDetect();
    expect(btn('undoButton')).not.toBeDisabled();
    fireEvent.click(btn('clearMarkersButton'));
    expect(screen.getByText(summary(0))).toBeInTheDocument();
    expect(btn('clearMarkersButton')).toBeDisabled();
    fireEvent.click(btn('undoButton'));
    expect(screen.getByText(summary(1))).toBeInTheDocument();
  });

  it('Undo starts disabled after loading a file', async () => {
    renderSlicer();
    fireEvent.click(screen.getByText(L('openButton')));
    await screen.findByText(L('autoDetectButton'));
    expect(btn('undoButton')).toBeDisabled();
    expect(btn('clearMarkersButton')).toBeDisabled();
  });

  it('Ctrl+Z undoes a clear', async () => {
    renderSlicer();
    await loadAndDetect();
    fireEvent.click(btn('clearMarkersButton'));
    act(() => { fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); });
    expect(screen.getByText(summary(1))).toBeInTheDocument();
  });

  it('Delete removes the marker at the selected position', async () => {
    renderSlicer();
    await loadAndDetect();
    const canvas = document.querySelector('canvas')!;
    fireEvent.mouseDown(canvas, { clientX: 260, button: 0 }); // ~0.52 s, next to the ~0.49 s marker
    fireEvent.mouseUp(canvas);
    act(() => { fireEvent.keyDown(window, { key: 'Delete' }); });
    expect(screen.getByText(summary(0))).toBeInTheDocument();
    fireEvent.click(btn('undoButton'));
    expect(screen.getByText(summary(1))).toBeInTheDocument();
  });

  it('Delete far from any marker does nothing', async () => {
    renderSlicer();
    await loadAndDetect();
    const canvas = document.querySelector('canvas')!;
    fireEvent.mouseDown(canvas, { clientX: 900, button: 0 });
    fireEvent.mouseUp(canvas);
    act(() => { fireEvent.keyDown(window, { key: 'Delete' }); });
    expect(screen.getByText(summary(1))).toBeInTheDocument();
  });

  it('asks before opening another file over existing markers, and keeps them on cancel', async () => {
    renderSlicer();
    await loadAndDetect();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const open = (window as unknown as { api: { file: { openAudioFile: ReturnType<typeof vi.fn> } } }).api.file.openAudioFile;
    open.mockClear();
    fireEvent.click(btn('openButton'));
    expect(confirm).toHaveBeenCalledWith(L('replaceConfirm', { count: 1 }));
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByText(summary(1))).toBeInTheDocument();
  });

  it('shows an inline error when the audio cannot be decoded', async () => {
    failDecode = true;
    const props = renderSlicer();
    fireEvent.click(screen.getByText(L('openButton')));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(L('loadFailed', { message: 'bad file' }));
    expect(props.onError).toHaveBeenCalledWith('load', 'bad file');
  });

  it('labels icon-only zoom buttons and the sensitivity input', async () => {
    renderSlicer();
    fireEvent.click(screen.getByText(L('openButton')));
    await screen.findByText(L('autoDetectButton'));
    expect(screen.getByRole('button', { name: L('zoomInLabel') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L('zoomOutLabel') })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: L('sensitivityInputLabel') })).toBeInTheDocument();
  });

  it('shows a shortcut guide and explains why slicing is disabled', async () => {
    renderSlicer();
    fireEvent.click(screen.getByText(L('openButton')));
    await screen.findByText(L('autoDetectButton'));
    expect(screen.getByTestId('slicer-shortcuts')).toHaveTextContent(L('shortcutsHint'));
    const save = btn('sliceAndSaveButton');
    expect(save).toBeDisabled();
    expect(save).toHaveAttribute('title', L('saveDisabledHint'));
  });

  it('announces auto-detect results as a status', async () => {
    renderSlicer();
    await loadAndDetect();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(L('autoDetectSuccess', { count: 1 })));
  });
});
