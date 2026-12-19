import type { LauncherCategory, LauncherGroup, LauncherItem } from '../types/launcher';
import { DEFAULT_GROUPS, groupIdForItem } from './launcherGroups';

export const DEFAULT_CATEGORY: LauncherCategory = DEFAULT_GROUPS[0].id;

// Items saved before groups existed have no value; unknown groups fall back to the first group.
export const itemCategory = (
  item: LauncherItem,
  groups: readonly LauncherGroup[] = DEFAULT_GROUPS
): LauncherCategory => groupIdForItem(item, groups);

export const filterByCategory = (
  items: LauncherItem[],
  category: LauncherCategory,
  groups: readonly LauncherGroup[] = DEFAULT_GROUPS
): LauncherItem[] => items.filter((item) => itemCategory(item, groups) === category);

// A drag reorders only the visible group. Put the reordered items back
// into the slots that group occupied so other groups keep their place.
export const mergeCategoryOrder = (
  all: LauncherItem[],
  reordered: LauncherItem[],
  category: LauncherCategory,
  groups: readonly LauncherGroup[] = DEFAULT_GROUPS
): LauncherItem[] => {
  const queue = [...reordered];
  return all.map((item) =>
    itemCategory(item, groups) === category ? (queue.shift() ?? item) : item
  );
};

// Case-insensitive match on name or target, across every group.
export const searchItems = (items: LauncherItem[], query: string): LauncherItem[] => {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return items;
  return items.filter(
    (item) => item.name.toLowerCase().includes(needle) || item.target.toLowerCase().includes(needle)
  );
};
