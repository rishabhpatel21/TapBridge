/**
 * Pure decisions for tray and background behaviour. Kept free of Electron
 * imports so they can be unit tested without a display.
 */

export const HIDDEN_LAUNCH_FLAG = '--hidden';
export const TRAY_ICON_SIZE_PX = 32;

export type ServerStatus = 'starting' | 'running' | 'error' | 'stopped';

/** True when the app was started by the OS at sign-in and should stay in the tray. */
export const isHiddenLaunch = (argv: readonly string[]): boolean => argv.includes(HIDDEN_LAUNCH_FLAG);

/** Closing the window hides it while a tray icon exists, unless the user chose Quit. */
export const shouldHideOnClose = (state: { isQuitting: boolean; hasTray: boolean }): boolean =>
  state.hasTray && !state.isQuitting;

/** Without a tray there is no way back to a hidden window, so closing it must quit. */
export const shouldQuitWhenAllWindowsClosed = (state: { platform: string; hasTray: boolean }): boolean =>
  state.platform !== 'darwin' && !state.hasTray;

/** Login items only make sense for an installed app, and Electron does not support them on Linux. */
export const canConfigureLoginItem = (state: { platform: string; isPackaged: boolean }): boolean =>
  state.isPackaged && (state.platform === 'win32' || state.platform === 'darwin');

const STATUS_LABELS: Record<ServerStatus, string> = {
  starting: 'starting',
  running: 'running',
  error: 'error',
  stopped: 'stopped'
};

export const trayTooltip = (status: ServerStatus | undefined): string =>
  `TapBridge - server ${status ? STATUS_LABELS[status] : STATUS_LABELS.starting}`;
