/**
 * Pure decisions for sign-in startup. Kept free of Electron imports so they can be unit tested
 * without a display.
 */

export const HIDDEN_LAUNCH_FLAG = '--hidden';

/** True when the app was started by the OS at sign-in and should stay in the tray. */
export const isHiddenLaunch = (argv: readonly string[]): boolean =>
  argv.includes(HIDDEN_LAUNCH_FLAG);

/** Login items only make sense for an installed app, and Electron does not support them on Linux. */
export const canConfigureLoginItem = (state: { platform: string; isPackaged: boolean }): boolean =>
  state.isPackaged && (state.platform === 'win32' || state.platform === 'darwin');
