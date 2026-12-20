/**
 * main-ipc-2: File > Open File (Ctrl+O) and File > Open Folder (Ctrl+Shift+O)
 * skip the unsaved-changes navigation guard.
 *
 * App.tsx routes sidebar navigation and window close through
 * `navigationGuardRef`, but the 'menu:openFile' / 'menu:openFolder' handlers
 * call setCurrentFile / setRoute('home') directly. The Editor is keyed by the
 * file path and resets its store on mount, so both actions throw away unsaved
 * edits and the undo history without asking.
 *
 * The route components are replaced by light stand-ins; the Editor stand-in
 * registers a blocking guard exactly like Editor.tsx does while
 * `hasUnsavedChanges` is true. App itself (the code under test) is real.
 */
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import type { NavigationGuard } from '../../../src/renderer/App';

vi.mock('../../../src/renderer/routes/Home', () => ({
  Home: () => React.createElement('div', { 'data-testid': 'home-route' }),
}));

vi.mock('../../../src/renderer/routes/Player', () => ({
  Player: () => React.createElement('div', { 'data-testid': 'player-route' }),
}));

vi.mock('../../../src/renderer/routes/Editor', () => ({
  Editor: ({
    file,
    onRegisterGuard,
  }: {
    file: { path: string };
    onRegisterGuard: (guard: NavigationGuard | null) => void;
  }) => {
    React.useEffect(() => {
      onRegisterGuard(() => ({ blocked: true, message: 'unsaved changes', onSave: async () => true }));
      return () => onRegisterGuard(null);
    }, [onRegisterGuard]);
    return React.createElement('div', { 'data-testid': 'editor-route' }, file.path);
  },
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

const OPEN_FILE = { path: 'C:/songs/a.bms', name: 'a.bms', folderPath: 'C:/songs' };
const OTHER_FILE_PATH = 'C:/songs/b.bms';

type Listener = (...args: unknown[]) => unknown;
const listeners = new Map<string, Listener>();
const openBmsFile = vi.fn<() => Promise<string | null>>();
const confirmClose = vi.fn();

async function emit(channel: string): Promise<void> {
  const listener = listeners.get(channel);
  if (!listener) throw new Error(`App did not subscribe to ${channel}`);
  await act(async () => {
    await listener();
  });
}

beforeEach(() => {
  listeners.clear();
  openBmsFile.mockReset();
  confirmClose.mockReset();
  // Session restore puts the app straight into the editor on OPEN_FILE.
  localStorage.setItem('bms-session', JSON.stringify({ lastRoute: 'editor', lastFile: OPEN_FILE }));
  (window as unknown as { api: unknown }).api = {
    on: (channel: string, cb: Listener) => {
      listeners.set(channel, cb);
      return () => listeners.delete(channel);
    },
    file: { openBmsFile },
    app: { confirmClose },
  };
});

afterEach(() => {
  localStorage.clear();
  delete (window as unknown as { api?: unknown }).api;
});

describe('main-ipc-2: File menu must respect the unsaved-changes guard', () => {
  it('control: window close with unsaved edits asks first (guard wiring works)', async () => {
    render(<App />);
    expect(screen.getByTestId('editor-route')).toHaveTextContent(OPEN_FILE.path);

    await emit('app:closeRequested');

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(confirmClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('editor-route')).toHaveTextContent(OPEN_FILE.path);
  });

  it('File > Open Folder keeps the dirty editor mounted and asks for confirmation', async () => {
    render(<App />);
    expect(screen.getByTestId('editor-route')).toBeInTheDocument();

    await emit('menu:openFolder');

    // The editor (and its unsaved state) must still be there...
    expect(screen.queryByTestId('editor-route')).toBeInTheDocument();
    expect(screen.queryByTestId('home-route')).not.toBeInTheDocument();
    // ...behind the same save / discard / cancel dialog the sidebar uses.
    expect(screen.queryByRole('dialog')).toBeInTheDocument();
  });

  it('File > Open File does not swap the dirty editor to another chart without confirmation', async () => {
    openBmsFile.mockResolvedValue(OTHER_FILE_PATH);
    render(<App />);
    expect(screen.getByTestId('editor-route')).toHaveTextContent(OPEN_FILE.path);

    await emit('menu:openFile');

    // Whether the file picker comes before or after the confirmation, the
    // editor must not have been remounted on the other chart yet.
    expect(screen.getByTestId('editor-route')).toHaveTextContent(OPEN_FILE.path);
    expect(screen.queryByRole('dialog')).toBeInTheDocument();
  });
});
