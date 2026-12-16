import type { LauncherCategory, LauncherItem } from '../types/launcher';

export const LAUNCHER_CATEGORIES: { id: LauncherCategory; label: string }[] = [
  { id: 'work', label: 'Work' },
  { id: 'games', label: 'Games' },
  { id: 'media', label: 'Media' }
];

export const DEFAULT_CATEGORY: LauncherCategory = 'work';

const isCategory = (value: unknown): value is LauncherCategory =>
  LAUNCHER_CATEGORIES.some((category) => category.id === value);

// Items saved before categories existed have no value; they live under Work.
export const itemCategory = (item: LauncherItem): LauncherCategory =>
  isCategory(item.category) ? item.category : DEFAULT_CATEGORY;

export const filterByCategory = (
  items: LauncherItem[],
  category: LauncherCategory
): LauncherItem[] => items.filter((item) => itemCategory(item) === category);

// A drag reorders only the visible category. Put the reordered items back
// into the slots that category occupied so other categories keep their place.
export const mergeCategoryOrder = (
  all: LauncherItem[],
  reordered: LauncherItem[],
  category: LauncherCategory
): LauncherItem[] => {
  const queue = [...reordered];
  return all.map((item) => (itemCategory(item) === category ? (queue.shift() ?? item) : item));
};

// Case-insensitive match on name or target, across every category.
export const searchItems = (items: LauncherItem[], query: string): LauncherItem[] => {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return items;
  return items.filter(
    (item) => item.name.toLowerCase().includes(needle) || item.target.toLowerCase().includes(needle)
  );
};
