import { useEffect } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { createKeepAwakeHolders } from '../services/obsKeepAwake';

const KEEP_AWAKE_TAG = 'tapbridge-obs';
const holders = createKeepAwakeHolders();

const releaseScreen = () => {
  try {
    deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
  } catch {
    // Nothing to undo if the native side is not there.
  }
};

/**
 * Keeps the screen on while `active`. It lets go on unmount, when `active` turns false (the app
 * went to the background or the option was switched off). Either call can be refused by the
 * system; that must never crash the screen. A late activation only undoes itself when no newer
 * hold is active, so switching off and on quickly cannot leave the screen free to sleep.
 */
export const useObsKeepAwake = (active: boolean): void => {
  useEffect(() => {
    if (!active) return undefined;
    let released = false;
    holders.acquire();
    activateKeepAwakeAsync(KEEP_AWAKE_TAG)
      .then(() => {
        if (released && holders.isIdle()) releaseScreen();
      })
      .catch(() => undefined);
    return () => {
      released = true;
      if (holders.release()) releaseScreen();
    };
  }, [active]);
};
