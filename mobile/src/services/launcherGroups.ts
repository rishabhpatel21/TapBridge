import type { LauncherGroup, LauncherItem } from '../types/launcher';
import { moveItem } from './gridLayout';

export const GROUPS_STORAGE_KEY = 'tapbridge_launcher_groups_v1';
export const MAX_GROUPS = 8;
export const MAX_GROUP_NAME_LENGTH = 20;

// The original fixed tabs. Their ids match the old built-in categories, so tiles saved before
// custom groups existed keep their group without any migration.
export const DEFAULT_GROUPS: LauncherGroup[] = [
  { id: 'work', name: 'Work' },
  { id: 'games', name: 'Games' },
  { id: 'media', name: 'Media' }
];

export type GroupResult = { ok: true; groups: LauncherGroup[] } | { ok: false; error: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const cleanName = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** Reads saved groups. Returns null when nothing usable is stored so the caller can seed defaults. */
export const parseStoredGroups = (raw: string): LauncherGroup[] | null => {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const seen = new Set<string>();
  const groups: LauncherGroup[] = [];
  for (const entry of data) {
    if (!isObject(entry) || typeof entry.id !== 'string' || typeof entry.name !== 'string') {
      continue;
    }
    const name = cleanName(entry.name).slice(0, MAX_GROUP_NAME_LENGTH);
    if (entry.id.length === 0 || name.length === 0 || seen.has(entry.id)) continue;
    seen.add(entry.id);
    groups.push({ id: entry.id, name });
    if (groups.length >= MAX_GROUPS) break;
  }
  return groups.length > 0 ? groups : null;
};

export const validateGroupName = (
  name: string,
  groups: readonly LauncherGroup[],
  exceptId?: string
): { ok: true; name: string } | { ok: false; error: string } => {
  const cleaned = cleanName(name);
  if (cleaned.length === 0) return { ok: false, error: 'Enter a group name' };
  if (cleaned.length > MAX_GROUP_NAME_LENGTH) {
    return { ok: false, error: `Use ${MAX_GROUP_NAME_LENGTH} characters or fewer` };
  }
  const taken = groups.some(
    (group) => group.id !== exceptId && group.name.toLowerCase() === cleaned.toLowerCase()
  );
  return taken
    ? { ok: false, error: 'A group with that name already exists' }
    : { ok: true, name: cleaned };
};

export const addGroup = (
  groups: readonly LauncherGroup[],
  name: string,
  id: string
): GroupResult => {
  if (groups.length >= MAX_GROUPS) {
    return { ok: false, error: `You can have up to ${MAX_GROUPS} groups` };
  }
  const checked = validateGroupName(name, groups);
  if (!checked.ok) return checked;
  return { ok: true, groups: [...groups, { id, name: checked.name }] };
};

export const renameGroup = (
  groups: readonly LauncherGroup[],
  id: string,
  name: string
): GroupResult => {
  if (!groups.some((group) => group.id === id)) return { ok: false, error: 'Group not found' };
  const checked = validateGroupName(name, groups, id);
  if (!checked.ok) return checked;
  return {
    ok: true,
    groups: groups.map((group) => (group.id === id ? { ...group, name: checked.name } : group))
  };
};

/** The last remaining group cannot be removed. */
export const removeGroup = (groups: readonly LauncherGroup[], id: string): GroupResult => {
  if (!groups.some((group) => group.id === id)) return { ok: false, error: 'Group not found' };
  if (groups.length <= 1) return { ok: false, error: 'Keep at least one group' };
  return { ok: true, groups: groups.filter((group) => group.id !== id) };
};

export const moveGroup = (
  groups: readonly LauncherGroup[],
  from: number,
  to: number
): LauncherGroup[] => moveItem(groups, from, to);

/** The group a tile shows in. Unknown or missing groups fall back to the first one. */
export const groupIdForItem = (
  item: Pick<LauncherItem, 'category'>,
  groups: readonly LauncherGroup[]
): string =>
  groups.find((group) => group.id === item.category)?.id ?? groups[0]?.id ?? DEFAULT_GROUPS[0].id;

/** Tiles from a deleted group move to the first remaining group, so nothing is lost. */
export const reassignItemsFromGroup = (
  items: readonly LauncherItem[],
  removedId: string,
  targetId: string
): LauncherItem[] =>
  items.map((item) => (item.category === removedId ? { ...item, category: targetId } : item));
