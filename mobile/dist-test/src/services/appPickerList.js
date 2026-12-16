"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildAppRows = exports.filterApps = exports.APP_FILTERS = void 0;
exports.APP_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'running', label: 'Running' },
    { id: 'added', label: 'Added' },
    { id: 'new', label: 'Not added' }
];
const sectionLetter = (name) => {
    const first = name.trim().charAt(0).toUpperCase();
    return /[A-Z]/.test(first) ? first : '#';
};
const filterApps = (apps, query, filter, addedIds, runningIds) => {
    const needle = query.trim().toLowerCase();
    return apps.filter((app) => {
        if (filter === 'running' && !runningIds.has(app.id))
            return false;
        if (filter === 'added' && !addedIds.has(app.id))
            return false;
        if (filter === 'new' && addedIds.has(app.id))
            return false;
        if (!needle)
            return true;
        return app.name.toLowerCase().includes(needle) || app.target.toLowerCase().includes(needle);
    });
};
exports.filterApps = filterApps;
// Alphabetical rows with a header row before each first letter. Names
// that do not start with a letter are grouped under '#', at the end.
const buildAppRows = (apps) => {
    const sorted = [...apps].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    const letters = new Map();
    for (const app of sorted) {
        const letter = sectionLetter(app.name);
        letters.set(letter, [...(letters.get(letter) ?? []), app]);
    }
    const ordered = [...letters.keys()].sort((a, b) => (a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)));
    return ordered.flatMap((letter) => [
        { kind: 'header', key: `h-${letter}`, letter },
        ...letters.get(letter).map((app) => ({ kind: 'app', key: app.id, app }))
    ]);
};
exports.buildAppRows = buildAppRows;
