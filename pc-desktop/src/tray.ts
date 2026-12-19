import { BrowserWindow, Menu, Tray, nativeImage, screen } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import path from 'path';
import { computePopoverPosition, isClickThatClosedPopover } from './trayPosition';

const POPOVER_WIDTH = 320;
const POPOVER_HEIGHT = 500;

export type TrayOptions = {
  preloadPath: string;
  pagePath: string;
  iconPath: string;
  showMain: () => void;
  quit: () => void;
  /** Optional "start when I sign in" toggle; omitted where unsupported. */
  loginItem?: { isEnabled: () => boolean; setEnabled: (enabled: boolean) => void };
};

export type TrayController = {
  sendState: (state: unknown) => void;
  hidePopover: () => void;
  /** While pinned the panel stays open when focus moves elsewhere. */
  setPinned: (pinned: boolean) => void;
  destroy: () => void;
};

export const createTray = (options: TrayOptions): TrayController => {
  const tray = new Tray(
    nativeImage.createFromPath(options.iconPath).resize({ width: 18, height: 18 })
  );
  tray.setToolTip('TapBridge');

  let popover: BrowserWindow | null = null;
  let lastState: unknown = null;
  let pinned = false;
  let closedByBlurAt: number | null = null;

  const ensurePopover = (): BrowserWindow => {
    if (popover && !popover.isDestroyed()) return popover;
    const win = new BrowserWindow({
      width: POPOVER_WIDTH,
      height: POPOVER_HEIGHT,
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      backgroundColor: '#080808',
      webPreferences: {
        preload: options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.on('blur', () => {
      if (pinned) return;
      closedByBlurAt = Date.now();
      win.hide();
    });
    win.webContents.on('did-finish-load', () => {
      if (lastState) win.webContents.send('state-update', lastState);
    });
    void win.loadFile(options.pagePath);
    popover = win;
    return win;
  };

  const togglePopover = () => {
    const win = ensurePopover();
    if (win.isVisible()) {
      win.hide();
      return;
    }
    if (isClickThatClosedPopover(closedByBlurAt, Date.now())) {
      closedByBlurAt = null;
      return;
    }
    const bounds = tray.getBounds();
    // The click just happened on the tray icon, so the cursor is on the right monitor even when
    // the icon's own bounds are stale (auto-hiding taskbar).
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const position = computePopoverPosition(
      bounds,
      { width: POPOVER_WIDTH, height: POPOVER_HEIGHT },
      display.workArea
    );
    win.setPosition(position.x, position.y, false);
    win.show();
    win.focus();
  };

  tray.on('click', togglePopover);
  const loginItem = options.loginItem;
  const loginItemEntries: MenuItemConstructorOptions[] = loginItem
    ? [
        {
          label: 'Start when I sign in',
          type: 'checkbox',
          checked: loginItem.isEnabled(),
          click: (item) => loginItem.setEnabled(item.checked)
        }
      ]
    : [];
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open TapBridge', click: options.showMain },
      ...loginItemEntries,
      { type: 'separator' },
      { label: 'Quit', click: options.quit }
    ])
  );
  // On Windows and Linux a right click shows the menu; keep left click for the popover.
  tray.on('right-click', () => tray.popUpContextMenu());

  return {
    sendState: (state) => {
      lastState = state;
      if (popover && !popover.isDestroyed()) popover.webContents.send('state-update', state);
    },
    hidePopover: () => popover?.hide(),
    setPinned: (value) => {
      pinned = value;
    },
    destroy: () => {
      if (popover && !popover.isDestroyed()) popover.destroy();
      tray.destroy();
    }
  };
};

export const defaultAssetPath = (name: string) => path.join(__dirname, '../src/assets', name);
