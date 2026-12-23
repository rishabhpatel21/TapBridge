import { useEffect } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

const KEEP_AWAKE_TAG = 'tapbridge-obs';

/**
 * Keeps the screen on while `active`. It lets go on unmount, when `active` turns false (the app
 * went to the background or the option was switched off). Either call can be refused by the
 * system; that must never crash the screen.
 */
export const useObsKeepAwake = (active: boolean): void => {
  useEffect(() => {
    if (!active) return undefined;
    let released = false;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG)
      .then(() => {
        // Released while the request was still on its way: undo it.
        if (released) deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      released = true;
      try {
        deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
      } catch {
        // Nothing to undo if the native side is not there.
      }
    };
  }, [active]);
};
