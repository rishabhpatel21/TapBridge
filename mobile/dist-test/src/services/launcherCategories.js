"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.searchItems = exports.mergeCategoryOrder = exports.filterByCategory = exports.itemCategory = exports.DEFAULT_CATEGORY = void 0;
const launcherGroups_1 = require("./launcherGroups");
exports.DEFAULT_CATEGORY = launcherGroups_1.DEFAULT_GROUPS[0].id;
// Items saved before groups existed have no value; unknown groups fall back to the first group.
const itemCategory = (item, groups = launcherGroups_1.DEFAULT_GROUPS) => (0, launcherGroups_1.groupIdForItem)(item, groups);
exports.itemCategory = itemCategory;
const filterByCategory = (items, category, groups = launcherGroups_1.DEFAULT_GROUPS) => items.filter((item) => (0, exports.itemCategory)(item, groups) === category);
exports.filterByCategory = filterByCategory;
// A drag reorders only the visible group. Put the reordered items back
// into the slots that group occupied so other groups keep their place.
const mergeCategoryOrder = (all, reordered, category, groups = launcherGroups_1.DEFAULT_GROUPS) => {
    const queue = [...reordered];
    return all.map((item) => (0, exports.itemCategory)(item, groups) === category ? (queue.shift() ?? item) : item);
};
exports.mergeCategoryOrder = mergeCategoryOrder;
// Case-insensitive match on name or target, across every group.
const searchItems = (items, query) => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0)
        return items;
    return items.filter((item) => item.name.toLowerCase().includes(needle) || item.target.toLowerCase().includes(needle));
};
exports.searchItems = searchItems;
