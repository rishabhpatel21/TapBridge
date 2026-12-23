"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shouldKeepAwake = exports.allScenesHidden = exports.visibleScenes = exports.withKeepScreenOn = exports.withSceneHidden = exports.hiddenScenesFor = exports.serializeObsOptions = exports.parseObsOptions = exports.MAX_PC_ID_LENGTH = exports.MAX_SCENE_NAME_LENGTH = exports.MAX_HIDDEN_SCENES_PER_PC = exports.MAX_STORED_PCS = exports.DEFAULT_OBS_OPTIONS = exports.OBS_OPTIONS_STORAGE_KEY = void 0;
exports.OBS_OPTIONS_STORAGE_KEY = 'tapbridge_obs_options_v1';
exports.DEFAULT_OBS_OPTIONS = { keepScreenOn: true, hiddenScenes: {} };
/** Bounds on what is read back, so a damaged or hostile value cannot grow without limit. */
exports.MAX_STORED_PCS = 50;
exports.MAX_HIDDEN_SCENES_PER_PC = 200;
exports.MAX_SCENE_NAME_LENGTH = 200;
exports.MAX_PC_ID_LENGTH = 200;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const readNames = (value) => {
    if (!Array.isArray(value))
        return [];
    const names = [];
    for (const entry of value) {
        if (typeof entry !== 'string' || entry.length === 0)
            continue;
        if (entry.length > exports.MAX_SCENE_NAME_LENGTH || names.includes(entry))
            continue;
        names.push(entry);
        if (names.length >= exports.MAX_HIDDEN_SCENES_PER_PC)
            break;
    }
    return names;
};
const readHidden = (value) => {
    const hidden = {};
    if (!isObject(value))
        return hidden;
    for (const [pcId, names] of Object.entries(value)) {
        if (Object.keys(hidden).length >= exports.MAX_STORED_PCS)
            break;
        if (pcId.length === 0 || pcId.length > exports.MAX_PC_ID_LENGTH)
            continue;
        const list = readNames(names);
        if (list.length > 0)
            hidden[pcId] = list;
    }
    return hidden;
};
/** Reads what was stored. Anything missing, unreadable or of the wrong type gives the default. */
const parseObsOptions = (raw) => {
    if (!raw)
        return { ...exports.DEFAULT_OBS_OPTIONS, hiddenScenes: {} };
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch {
        return { ...exports.DEFAULT_OBS_OPTIONS, hiddenScenes: {} };
    }
    if (!isObject(parsed))
        return { ...exports.DEFAULT_OBS_OPTIONS, hiddenScenes: {} };
    return {
        keepScreenOn: typeof parsed.keepScreenOn === 'boolean'
            ? parsed.keepScreenOn
            : exports.DEFAULT_OBS_OPTIONS.keepScreenOn,
        hiddenScenes: readHidden(parsed.hiddenScenes)
    };
};
exports.parseObsOptions = parseObsOptions;
const serializeObsOptions = (options) => JSON.stringify({
    keepScreenOn: options.keepScreenOn,
    hiddenScenes: readHidden(options.hiddenScenes)
});
exports.serializeObsOptions = serializeObsOptions;
const hiddenScenesFor = (options, pcId) => pcId ? (options.hiddenScenes[pcId] ?? []) : [];
exports.hiddenScenesFor = hiddenScenesFor;
/** Hides or shows one scene for one PC. Other PCs are left as they were. */
const withSceneHidden = (options, pcId, scene, hidden) => {
    if (!pcId || !scene)
        return options;
    const current = options.hiddenScenes[pcId] ?? [];
    const has = current.includes(scene);
    if (hidden === has)
        return options;
    const next = hidden ? [...current, scene] : current.filter((name) => name !== scene);
    const { [pcId]: _old, ...others } = options.hiddenScenes;
    return {
        ...options,
        hiddenScenes: readHidden(next.length > 0 ? { ...others, [pcId]: next } : others)
    };
};
exports.withSceneHidden = withSceneHidden;
const withKeepScreenOn = (options, keepScreenOn) => options.keepScreenOn === keepScreenOn ? options : { ...options, keepScreenOn };
exports.withKeepScreenOn = withKeepScreenOn;
/** The scenes to draw: the hidden ones are left out, but the one on air always shows. */
const visibleScenes = (scenes, hidden, current) => {
    if (!hidden || hidden.length === 0)
        return [...scenes];
    return scenes.filter((scene) => scene === current || !hidden.includes(scene));
};
exports.visibleScenes = visibleScenes;
/** Every scene is hidden and none is on air, so the panel would show an empty list. */
const allScenesHidden = (scenes, visible) => scenes.length > 0 && visible.length === 0;
exports.allScenesHidden = allScenesHidden;
/** The screen stays on only while the OBS screen is open, the app is in front and it is allowed. */
const shouldKeepAwake = (input) => input.panelOpen && input.appActive && input.enabled;
exports.shouldKeepAwake = shouldKeepAwake;
