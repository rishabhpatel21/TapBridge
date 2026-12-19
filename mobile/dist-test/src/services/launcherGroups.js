"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reassignItemsFromGroup = exports.groupIdForItem = exports.moveGroup = exports.removeGroup = exports.renameGroup = exports.addGroup = exports.validateGroupName = exports.parseStoredGroups = exports.DEFAULT_GROUPS = exports.MAX_GROUP_NAME_LENGTH = exports.MAX_GROUPS = exports.GROUPS_STORAGE_KEY = void 0;
const gridLayout_1 = require("./gridLayout");
exports.GROUPS_STORAGE_KEY = 'tapbridge_launcher_groups_v1';
exports.MAX_GROUPS = 8;
exports.MAX_GROUP_NAME_LENGTH = 20;
// The original fixed tabs. Their ids match the old built-in categories, so tiles saved before
// custom groups existed keep their group without any migration.
exports.DEFAULT_GROUPS = [
    { id: 'work', name: 'Work' },
    { id: 'games', name: 'Games' },
    { id: 'media', name: 'Media' }
];
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const cleanName = (value) => value.replace(/\s+/g, ' ').trim();
/** Reads saved groups. Returns null when nothing usable is stored so the caller can seed defaults. */
const parseStoredGroups = (raw) => {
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
    const groups = [];
    for (const entry of data) {
        if (!isObject(entry) || typeof entry.id !== 'string' || typeof entry.name !== 'string') {
            continue;
        }
        const name = cleanName(entry.name).slice(0, exports.MAX_GROUP_NAME_LENGTH);
        if (entry.id.length === 0 || name.length === 0 || seen.has(entry.id))
            continue;
        seen.add(entry.id);
        groups.push({ id: entry.id, name });
        if (groups.length >= exports.MAX_GROUPS)
            break;
    }
    return groups.length > 0 ? groups : null;
};
exports.parseStoredGroups = parseStoredGroups;
const validateGroupName = (name, groups, exceptId) => {
    const cleaned = cleanName(name);
    if (cleaned.length === 0)
        return { ok: false, error: 'Enter a group name' };
    if (cleaned.length > exports.MAX_GROUP_NAME_LENGTH) {
        return { ok: false, error: `Use ${exports.MAX_GROUP_NAME_LENGTH} characters or fewer` };
    }
    const taken = groups.some((group) => group.id !== exceptId && group.name.toLowerCase() === cleaned.toLowerCase());
    return taken
        ? { ok: false, error: 'A group with that name already exists' }
        : { ok: true, name: cleaned };
};
exports.validateGroupName = validateGroupName;
const addGroup = (groups, name, id) => {
    if (groups.length >= exports.MAX_GROUPS) {
        return { ok: false, error: `You can have up to ${exports.MAX_GROUPS} groups` };
    }
    const checked = (0, exports.validateGroupName)(name, groups);
    if (!checked.ok)
        return checked;
    return { ok: true, groups: [...groups, { id, name: checked.name }] };
};
exports.addGroup = addGroup;
const renameGroup = (groups, id, name) => {
    if (!groups.some((group) => group.id === id))
        return { ok: false, error: 'Group not found' };
    const checked = (0, exports.validateGroupName)(name, groups, id);
    if (!checked.ok)
        return checked;
    return {
        ok: true,
        groups: groups.map((group) => (group.id === id ? { ...group, name: checked.name } : group))
    };
};
exports.renameGroup = renameGroup;
/** The last remaining group cannot be removed. */
const removeGroup = (groups, id) => {
    if (!groups.some((group) => group.id === id))
        return { ok: false, error: 'Group not found' };
    if (groups.length <= 1)
        return { ok: false, error: 'Keep at least one group' };
    return { ok: true, groups: groups.filter((group) => group.id !== id) };
};
exports.removeGroup = removeGroup;
const moveGroup = (groups, from, to) => (0, gridLayout_1.moveItem)(groups, from, to);
exports.moveGroup = moveGroup;
/** The group a tile shows in. Unknown or missing groups fall back to the first one. */
const groupIdForItem = (item, groups) => groups.find((group) => group.id === item.category)?.id ?? groups[0]?.id ?? exports.DEFAULT_GROUPS[0].id;
exports.groupIdForItem = groupIdForItem;
/** Tiles from a deleted group move to the first remaining group, so nothing is lost. */
const reassignItemsFromGroup = (items, removedId, targetId) => items.map((item) => (item.category === removedId ? { ...item, category: targetId } : item));
exports.reassignItemsFromGroup = reassignItemsFromGroup;
