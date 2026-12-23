import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_OBS_OPTIONS,
  OBS_OPTIONS_STORAGE_KEY,
  type ObsOptions,
  hiddenScenesFor,
  parseObsOptions,
  serializeObsOptions,
  withKeepScreenOn,
  withSceneHidden
} from '../services/obsOptions';

export type ObsOptionsApi = {
  options: ObsOptions;
  /** The scenes hidden for the PC `pcId`. Empty without a PC. */
  hidden: string[];
  setKeepScreenOn: (keepScreenOn: boolean) => void;
  setSceneHidden: (scene: string, hidden: boolean) => void;
};

/** The OBS screen's choices, kept on this phone. Hidden scenes belong to one PC each. */
export const useObsOptions = (pcId: string | null | undefined): ObsOptionsApi => {
  const [options, setOptions] = useState<ObsOptions>(DEFAULT_OBS_OPTIONS);
  const latest = useRef(options);
  /** A choice made before the stored ones were read must not be overwritten by them. */
  const touched = useRef(false);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(OBS_OPTIONS_STORAGE_KEY)
      .then((raw) => {
        if (!mounted || touched.current) return;
        latest.current = parseObsOptions(raw);
        setOptions(latest.current);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const update = useCallback((change: (current: ObsOptions) => ObsOptions) => {
    touched.current = true;
    const next = change(latest.current);
    if (next === latest.current) return;
    latest.current = next;
    setOptions(next);
    AsyncStorage.setItem(OBS_OPTIONS_STORAGE_KEY, serializeObsOptions(next)).catch(() => undefined);
  }, []);

  const setKeepScreenOn = useCallback(
    (keepScreenOn: boolean) => update((current) => withKeepScreenOn(current, keepScreenOn)),
    [update]
  );

  const setSceneHidden = useCallback(
    (scene: string, hidden: boolean) => {
      if (!pcId) return;
      update((current) => withSceneHidden(current, pcId, scene, hidden));
    },
    [pcId, update]
  );

  return { options, hidden: hiddenScenesFor(options, pcId), setKeepScreenOn, setSceneHidden };
};
