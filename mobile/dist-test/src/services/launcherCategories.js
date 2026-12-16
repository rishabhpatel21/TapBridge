"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.searchItems = exports.mergeCategoryOrder = exports.filterByCategory = exports.itemCategory = exports.DEFAULT_CATEGORY = exports.LAUNCHER_CATEGORIES = void 0;
exports.LAUNCHER_CATEGORIES = [
    { id: 'work', label: 'Work' },
    { id: 'games', label: 'Games' },
    { id: 'media', label: 'Media' }
];
exports.DEFAULT_CATEGORY = 'work';
const isCategory = (value) => exports.LAUNCHER_CATEGORIES.some((category) => category.id === value);
// Items saved before categories existed have no value; they live under Work.
const itemCategory = (item) => isCategory(item.category) ? item.category : exports.DEFAULT_CATEGORY;
exports.itemCategory = itemCategory;
const filterByCategory = (items, category) => items.filter((item) => (0, exports.itemCategory)(item) === category);
exports.filterByCategory = filterByCategory;
// A drag reorders only the visible category. Put the reordered items back
// into the slots that category occupied so other categories keep their place.
const mergeCategoryOrder = (all, reordered, category) => {
    const queue = [...reordered];
    return all.map((item) => ((0, exports.itemCategory)(item) === category ? (queue.shift() ?? item) : item));
};
exports.mergeCategoryOrder = mergeCategoryOrder;
// Case-insensitive match on name or target, across every category.
const searchItems = (items, query) => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0)
        return items;
    return items.filter((item) => item.name.toLowerCase().includes(needle) || item.target.toLowerCase().includes(needle));
};
exports.searchItems = searchItems;
