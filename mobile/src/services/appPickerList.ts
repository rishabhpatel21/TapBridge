import type { AppEntry } from '../types/ws';

export type AppFilter = 'all' | 'running' | 'added' | 'new';

export const APP_FILTERS: { id: AppFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'added', label: 'Added' },
  { id: 'new', label: 'Not added' }
];

export type AppListRow =
  { kind: 'header'; key: string; letter: string } | { kind: 'app'; key: string; app: AppEntry };

const sectionLetter = (name: string): string => {
  const first = name.trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
};

export const filterApps = (
  apps: AppEntry[],
  query: string,
  filter: AppFilter,
  addedIds: ReadonlySet<string>,
  runningIds: ReadonlySet<string>
): AppEntry[] => {
  const needle = query.trim().toLowerCase();
  return apps.filter((app) => {
    if (filter === 'running' && !runningIds.has(app.id)) return false;
    if (filter === 'added' && !addedIds.has(app.id)) return false;
    if (filter === 'new' && addedIds.has(app.id)) return false;
    if (!needle) return true;
    return app.name.toLowerCase().includes(needle) || app.target.toLowerCase().includes(needle);
  });
};

// Alphabetical rows with a header row before each first letter. Names
// that do not start with a letter are grouped under '#', at the end.
export const buildAppRows = (apps: AppEntry[]): AppListRow[] => {
  const sorted = [...apps].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
  const letters = new Map<string, AppEntry[]>();
  for (const app of sorted) {
    const letter = sectionLetter(app.name);
    letters.set(letter, [...(letters.get(letter) ?? []), app]);
  }
  const ordered = [...letters.keys()].sort((a, b) =>
    a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)
  );
  return ordered.flatMap((letter) => [
    { kind: 'header' as const, key: `h-${letter}`, letter },
    ...letters.get(letter)!.map((app) => ({ kind: 'app' as const, key: app.id, app }))
  ]);
};
