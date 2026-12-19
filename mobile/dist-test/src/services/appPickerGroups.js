"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveTargetGroup = exports.groupName = exports.groupIdsByItem = void 0;
const launcherGroups_1 = require("./launcherGroups");
/** For every tile already on the grid, the id of the group it shows in (app id -> group id). */
const groupIdsByItem = (items, groups) => {
    const map = {};
    for (const item of items)
        map[item.id] = (0, launcherGroups_1.groupIdForItem)(item, groups);
    return map;
};
exports.groupIdsByItem = groupIdsByItem;
const groupName = (groups, id) => groups.find((group) => group.id === id)?.name ?? '';
exports.groupName = groupName;
/** The group new apps go into: the chosen one if it still exists, else the first group. */
const resolveTargetGroup = (groups, chosenId) => groups.find((group) => group.id === chosenId)?.id ?? groups[0]?.id ?? '';
exports.resolveTargetGroup = resolveTargetGroup;
