import type { LauncherGroup, LauncherItem } from '../types/launcher';
import { groupIdForItem } from './launcherGroups';

/** For every tile already on the grid, the id of the group it shows in (app id -> group id). */
export const groupIdsByItem = (
  items: readonly LauncherItem[],
  groups: readonly LauncherGroup[]
): Record<string, string> => {
  const map: Record<string, string> = {};
  for (const item of items) map[item.id] = groupIdForItem(item, groups);
  return map;
};

export const groupName = (groups: readonly LauncherGroup[], id: string | undefined): string =>
  groups.find((group) => group.id === id)?.name ?? '';

/** The group new apps go into: the chosen one if it still exists, else the first group. */
export const resolveTargetGroup = (
  groups: readonly LauncherGroup[],
  chosenId: string | null | undefined
): string => groups.find((group) => group.id === chosenId)?.id ?? groups[0]?.id ?? '';
