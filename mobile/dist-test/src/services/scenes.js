"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.refreshScenesPlacements = exports.fitsDragHint = exports.dragTargetIndex = exports.removeItemFromScenes = exports.removeScene = exports.sceneIconItems = exports.SCENE_ICON_PREVIEW_MAX = exports.existingSceneItemIds = exports.canSaveScene = exports.filterSceneItems = exports.moveSceneItem = exports.updateScene = exports.addScene = exports.parseStoredScenes = exports.sceneResultMessage = exports.runScene = exports.planSceneRun = exports.validateScene = exports.DEFAULT_SCENE_DELAY_MS = exports.SCENE_DELAY_CHOICES_MS = exports.MAX_SCENE_NAME_LENGTH = exports.MAX_SCENE_DELAY_MS = exports.MAX_SCENE_ITEMS = exports.MAX_SCENES = exports.SCENES_STORAGE_KEY = void 0;
const gridLayout_1 = require("./gridLayout");
const placements_1 = require("./placements");
/**
 * Scenes: a named list of tiles that launch one after another, such as "Stream" opening OBS,
 * Discord and a music player. Scenes live only on the phone and reuse the normal launch message
 * for each tile, so the PC checks every one against its own list of allowed apps and sites.
 * Kept free of React Native so it can be unit tested.
 */
exports.SCENES_STORAGE_KEY = 'tapbridge_scenes_v1';
exports.MAX_SCENES = 8;
exports.MAX_SCENE_ITEMS = 12;
exports.MAX_SCENE_DELAY_MS = 10_000;
exports.MAX_SCENE_NAME_LENGTH = 20;
exports.SCENE_DELAY_CHOICES_MS = [0, 500, 1000, 3000];
exports.DEFAULT_SCENE_DELAY_MS = 1000;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const cleanName = (value) => value.replace(/\s+/g, ' ').trim();
/** Returns a clean copy of `scene`, or throws when it is not a usable scene. */
const validateScene = (scene) => {
    if (!isObject(scene))
        throw new Error('Scene must be an object');
    const { id, name, itemIds, delayMs } = scene;
    if (typeof id !== 'string' || id.length === 0)
        throw new Error('Scene needs an id');
    if (typeof name !== 'string')
        throw new Error('Scene needs a name');
    const cleaned = cleanName(name);
    if (cleaned.length === 0)
        throw new Error('Enter a scene name');
    if (cleaned.length > exports.MAX_SCENE_NAME_LENGTH) {
        throw new Error(`Use ${exports.MAX_SCENE_NAME_LENGTH} characters or fewer`);
    }
    if (!Array.isArray(itemIds) || itemIds.length === 0)
        throw new Error('Pick at least one tile');
    if (itemIds.length > exports.MAX_SCENE_ITEMS) {
        throw new Error(`A scene can open up to ${exports.MAX_SCENE_ITEMS} tiles`);
    }
    if (itemIds.some((item) => typeof item !== 'string' || item.length === 0)) {
        throw new Error('Scene tiles must be tile ids');
    }
    if (typeof delayMs !== 'number' ||
        !Number.isInteger(delayMs) ||
        delayMs < 0 ||
        delayMs > exports.MAX_SCENE_DELAY_MS) {
        throw new Error(`Wait must be 0 to ${exports.MAX_SCENE_DELAY_MS} ms`);
    }
    const uniqueIds = [...new Set(itemIds)];
    const placements = (0, placements_1.parsePlacements)(scene.placements, uniqueIds);
    return {
        id,
        name: cleaned,
        itemIds: uniqueIds,
        delayMs,
        ...(placements ? { placements } : {})
    };
};
exports.validateScene = validateScene;
const planSceneRun = (scene, items) => {
    const byId = new Map(items.map((item) => [item.id, item]));
    const run = [];
    const missingIds = [];
    for (const id of scene.itemIds) {
        const item = byId.get(id);
        if (item)
            run.push(item);
        else
            missingIds.push(id);
    }
    return { run, missingIds, delayMs: scene.delayMs };
};
exports.planSceneRun = planSceneRun;
/**
 * Launches each tile in order, waiting `plan.delayMs` between tiles (not after the last). One tile
 * failing or throwing does not stop the rest.
 */
const runScene = async (plan, launch, sleep) => {
    const launched = [];
    const failed = [];
    for (let index = 0; index < plan.run.length; index += 1) {
        const item = plan.run[index];
        let ok = false;
        try {
            ok = await launch(item);
        }
        catch {
            ok = false;
        }
        (ok ? launched : failed).push(item.id);
        if (plan.delayMs > 0 && index < plan.run.length - 1)
            await sleep(plan.delayMs);
    }
    return { launched, failed };
};
exports.runScene = runScene;
/** "Launched 3 of 4. Failed: Discord". `total` counts every tile in the scene, deleted ones too. */
const sceneResultMessage = (result, items, total) => {
    const names = new Map(items.map((item) => [item.id, item.name]));
    const failedNames = result.failed.map((id) => names.get(id) ?? 'a tile');
    const removed = total - result.launched.length - result.failed.length;
    if (removed > 0)
        failedNames.push(`${removed} removed ${removed === 1 ? 'tile' : 'tiles'}`);
    const base = `Launched ${result.launched.length} of ${total}`;
    return failedNames.length > 0 ? `${base}. Failed: ${failedNames.join(', ')}` : base;
};
exports.sceneResultMessage = sceneResultMessage;
/** Reads saved scenes. Bad or duplicate entries are dropped; bad JSON gives an empty list. */
const parseStoredScenes = (raw) => {
    let data;
    try {
        data = JSON.parse(raw);
    }
    catch {
        return [];
    }
    if (!Array.isArray(data))
        return [];
    const seen = new Set();
    const scenes = [];
    for (const entry of data) {
        try {
            const scene = (0, exports.validateScene)(entry);
            if (seen.has(scene.id))
                continue;
            seen.add(scene.id);
            scenes.push(scene);
        }
        catch {
            // Skip a record that no longer validates so one bad entry cannot hide the rest.
        }
        if (scenes.length >= exports.MAX_SCENES)
            break;
    }
    return scenes;
};
exports.parseStoredScenes = parseStoredScenes;
const addScene = (scenes, draft, id) => {
    if (scenes.length >= exports.MAX_SCENES) {
        return { ok: false, error: `You can have up to ${exports.MAX_SCENES} scenes` };
    }
    let scene;
    try {
        scene = (0, exports.validateScene)({ id, ...draft });
    }
    catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Invalid scene' };
    }
    const taken = scenes.some((existing) => existing.name.toLowerCase() === scene.name.toLowerCase());
    if (taken)
        return { ok: false, error: 'A scene with that name already exists' };
    return { ok: true, scenes: [...scenes, scene] };
};
exports.addScene = addScene;
/**
 * Replaces the scene `id` with `draft`, keeping its id and its place in the list. Same checks as
 * `addScene`, except the name may stay as it is and the scene limit does not apply to an edit.
 */
const updateScene = (scenes, id, draft) => {
    const index = scenes.findIndex((scene) => scene.id === id);
    if (index < 0)
        return { ok: false, error: 'That scene no longer exists' };
    let updated;
    try {
        updated = (0, exports.validateScene)({ id, ...draft });
    }
    catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Invalid scene' };
    }
    const taken = scenes.some((existing) => existing.id !== id && existing.name.toLowerCase() === updated.name.toLowerCase());
    if (taken)
        return { ok: false, error: 'A scene with that name already exists' };
    return { ok: true, scenes: scenes.map((scene, i) => (i === index ? updated : scene)) };
};
exports.updateScene = updateScene;
/** Moves one picked tile id to a new position. Out-of-range moves return the list unchanged. */
const moveSceneItem = (ids, from, to) => (0, gridLayout_1.moveItem)(ids, from, to);
exports.moveSceneItem = moveSceneItem;
/** Tiles whose name contains `query`, ignoring case and surrounding spaces. Blank keeps all. */
const filterSceneItems = (items, query) => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0)
        return [...items];
    return items.filter((item) => item.name.toLowerCase().includes(needle));
};
exports.filterSceneItems = filterSceneItems;
/** True when `draft` would pass the scene checks: a name and 1 to MAX_SCENE_ITEMS tiles. */
const canSaveScene = (draft) => {
    try {
        (0, exports.validateScene)({ id: 'draft', ...draft });
        return true;
    }
    catch {
        return false;
    }
};
exports.canSaveScene = canSaveScene;
/** Ids of the scene's tiles that still exist, in scene order. Used to prefill the editor. */
const existingSceneItemIds = (scene, items) => {
    const known = new Set(items.map((item) => item.id));
    return scene.itemIds.filter((id) => known.has(id));
};
exports.existingSceneItemIds = existingSceneItemIds;
exports.SCENE_ICON_PREVIEW_MAX = 4;
/** Up to `max` of the scene's tiles, in order, for the icon preview. Deleted tiles are skipped. */
const sceneIconItems = (scene, items, max = exports.SCENE_ICON_PREVIEW_MAX) => (0, exports.planSceneRun)(scene, items).run.slice(0, Math.max(0, max));
exports.sceneIconItems = sceneIconItems;
const removeScene = (scenes, id) => scenes.filter((scene) => scene.id !== id);
exports.removeScene = removeScene;
/** Takes a deleted tile out of every scene; a scene left with no tiles is removed. */
const removeItemFromScenes = (scenes, itemId) => scenes.flatMap((scene) => {
    if (!scene.itemIds.includes(itemId))
        return [scene];
    const itemIds = scene.itemIds.filter((id) => id !== itemId);
    if (itemIds.length === 0)
        return [];
    const { placements: _old, ...rest } = scene;
    const placements = (0, placements_1.prunePlacements)(scene.placements, itemIds);
    return [{ ...rest, itemIds, ...(placements ? { placements } : {}) }];
});
exports.removeItemFromScenes = removeItemFromScenes;
/** Slot a dragged strip icon lands in after moving `translation` px sideways, clamped to the list. */
const dragTargetIndex = (from, translation, stride, count) => {
    if (count <= 0 || stride <= 0)
        return 0;
    const target = from + Math.round(translation / stride);
    return Math.min(count - 1, Math.max(0, target));
};
exports.dragTargetIndex = dragTargetIndex;
/**
 * True when "Drag to reorder" fits next to the icons without covering them. It only makes sense
 * with two or more icons, and an unmeasured strip (width 0) shows no hint.
 */
const fitsDragHint = (layout) => {
    const { stripWidth, count, iconSize, separator, edgePadding, hintWidth } = layout;
    if (count < 2 || stripWidth <= 0)
        return false;
    const icons = count * iconSize + (count - 1) * separator;
    return stripWidth >= edgePadding + icons + hintWidth + edgePadding;
};
exports.fitsDragHint = fitsDragHint;
/**
 * Updates the remembered screen numbers and sizes of every scene from the PC's list. Returns the
 * very same array when nothing changed, so nothing is saved for nothing.
 */
const refreshScenesPlacements = (scenes, pcId, screens) => {
    let changed = false;
    const next = scenes.map((scene) => {
        const placements = (0, placements_1.refreshPlacements)(scene.placements, pcId, screens);
        if (placements === scene.placements || !placements)
            return scene;
        changed = true;
        return { ...scene, placements };
    });
    return changed ? next : scenes;
};
exports.refreshScenesPlacements = refreshScenesPlacements;
