"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.removeLauncherItem = exports.updateLauncherItem = exports.upsertLauncherItem = exports.parseStoredItems = exports.isLauncherItem = void 0;
const ICON_SETS = ['Ionicons', 'MaterialCommunityIcons', 'FontAwesome5'];
const MAX_CATEGORY_LENGTH = 64;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isIcon = (value) => {
    if (!isObject(value))
        return false;
    if (value.type === 'image')
        return typeof value.uri === 'string' && value.uri.length > 0;
    return (typeof value.set === 'string' &&
        ICON_SETS.includes(value.set) &&
        typeof value.name === 'string' &&
        typeof value.color === 'string');
};
const isLauncherItem = (value) => isObject(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.name === 'string' &&
    (value.kind === 'app' || value.kind === 'website') &&
    typeof value.target === 'string' &&
    isIcon(value.icon) &&
    (value.category === undefined ||
        (typeof value.category === 'string' &&
            value.category.length > 0 &&
            value.category.length <= MAX_CATEGORY_LENGTH));
exports.isLauncherItem = isLauncherItem;
/**
 * Parses the saved tile list. Returns null when the stored value is not a JSON array,
 * (or holds nothing usable) so the caller can fall back to defaults. Malformed or duplicate entries are dropped
 * so one bad record cannot break the whole screen.
 */
const parseStoredItems = (raw) => {
    let data;
    try {
        data = JSON.parse(raw);
    }
    catch {
        return null;
    }
    if (!Array.isArray(data))
        return null;
    const seen = new Set();
    const items = [];
    for (const candidate of data) {
        if (!(0, exports.isLauncherItem)(candidate) || seen.has(candidate.id))
            continue;
        seen.add(candidate.id);
        items.push(candidate);
    }
    // A non-empty list where nothing is usable is corruption, not a user choice.
    return items.length === 0 && data.length > 0 ? null : items;
};
exports.parseStoredItems = parseStoredItems;
const upsertLauncherItem = (items, item) => items.some((existing) => existing.id === item.id)
    ? items.map((existing) => (existing.id === item.id ? item : existing))
    : [...items, item];
exports.upsertLauncherItem = upsertLauncherItem;
const updateLauncherItem = (items, item) => items.map((existing) => (existing.id === item.id ? item : existing));
exports.updateLauncherItem = updateLauncherItem;
const removeLauncherItem = (items, id) => items.filter((item) => item.id !== id);
exports.removeLauncherItem = removeLauncherItem;
