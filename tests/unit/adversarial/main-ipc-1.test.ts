// @vitest-environment node

/**
 * main-ipc-1: View > Reload / Force Reload (default accelerators Ctrl+R and
 * Ctrl+Shift+R) reload the renderer without asking about unsaved edits.
 *
 * `role: 'reload'` / `role: 'forceReload'` call webContents.reload() straight
 * from the main process. Nothing consults the renderer's navigation guard (the
 * window-close guard in src/main/index.ts only covers the `close` event and the
 * renderer has no `beforeunload` handler), so the editor store is rebuilt from
 * disk and every unsaved edit plus the undo history is gone.
 *
 * Ctrl+R is also the editor's own "Randomize" shortcut. Editor.tsx only calls
 * preventDefault() when it handles the key, so with focus in an input / select
 * or while a modal is open the key falls through to the menu accelerator.
 *
 * A shipped build must not expose a reload that bypasses the unsaved-changes
 * guard. Either drop the items when packaged, or replace the roles with click
 * handlers that go through the same confirmation round trip as window close.
 * The test pins the packaged build (app.isPackaged === true and no
 * ELECTRON_RENDERER_URL dev server).
 */

const electronMock = vi.hoisted(() => ({
  template: [] as Array<Record<string, unknown>>,
}));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  Menu: {
    buildFromTemplate: vi.fn((template: Array<Record<string, unknown>>) => {
      electronMock.template = template;
      return { template };
    }),
    setApplicationMenu: vi.fn(),
  },
  BrowserWindow: { getFocusedWindow: vi.fn(() => null) },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
}));

import { createMenu } from '../../../src/main/menu';

/** Every `role` used anywhere in the template, lower-cased (Electron roles are case-insensitive). */
function collectRoles(items: Array<Record<string, unknown>>): string[] {
  const roles: string[] = [];
  for (const item of items) {
    if (typeof item.role === 'string') roles.push(item.role.toLowerCase());
    if (Array.isArray(item.submenu)) roles.push(...collectRoles(item.submenu as Array<Record<string, unknown>>));
  }
  return roles;
}

describe('main-ipc-1: application menu must not reload the renderer past the unsaved-changes guard', () => {
  const savedDevUrl = process.env['ELECTRON_RENDERER_URL'];

  beforeEach(() => {
    electronMock.template = [];
    delete process.env['ELECTRON_RENDERER_URL'];
  });

  afterEach(() => {
    if (savedDevUrl === undefined) delete process.env['ELECTRON_RENDERER_URL'];
    else process.env['ELECTRON_RENDERER_URL'] = savedDevUrl;
  });

  it('builds a menu at all (setup sanity check)', () => {
    createMenu('ko');
    expect(electronMock.template.length).toBeGreaterThan(0);
    expect(collectRoles(electronMock.template)).toContain('quit');
  });

  it('has no unguarded role "reload" (Ctrl+R) in a packaged build', () => {
    createMenu('ko');
    expect(collectRoles(electronMock.template)).not.toContain('reload');
  });

  it('has no unguarded role "forceReload" (Ctrl+Shift+R) in a packaged build', () => {
    createMenu('ko');
    expect(collectRoles(electronMock.template)).not.toContain('forcereload');
  });
});
