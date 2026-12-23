import { useMemo } from 'react';
import { useConnectionContext } from '../state/ConnectionContext';
import { useLauncherItemsContext } from '../state/LauncherItemsContext';
import { appNamesOnMissing, missingScreens, type MissingScreen } from '../services/placements';
import type { Screen } from '../types/ws';

/**
 * The screens that scenes of the active PC are set to open on but the PC no longer lists, and the
 * apps set to each. Nothing is missing until the PC has listed its screens.
 */
export const useMissingScreens = (screens: Screen[] | null) => {
  const { activePc } = useConnectionContext();
  const { scenes, items } = useLauncherItemsContext();
  const pcId = activePc?.pcId ?? null;
  return useMemo(() => {
    const missing: MissingScreen[] = missingScreens(scenes, pcId, screens);
    const names = new Map(items.map((item) => [item.id, item.name]));
    const appNamesByScreen = appNamesOnMissing(scenes, pcId, missing, (id) => names.get(id));
    return { missing, appNamesByScreen };
  }, [scenes, items, pcId, screens]);
};
