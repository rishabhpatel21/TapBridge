/**
 * Choices about the OBS screen that belong to this phone only. They are not secrets and are kept
 * in plain storage like the phone's other preferences.
 */
export type ObsOptions = {
  keepScreenOn: boolean;
  /** Scene names hidden on this phone, by the id of the PC they belong to. */
  hiddenScenes: Record<string, string[]>;
};

export const OBS_OPTIONS_STORAGE_KEY = 'tapbridge_obs_options_v1';
export const DEFAULT_OBS_OPTIONS: ObsOptions = { keepScreenOn: true, hiddenScenes: {} };

/** Bounds on what is read back, so a damaged or hostile value cannot grow without limit. */
export const MAX_STORED_PCS = 50;
export const MAX_HIDDEN_SCENES_PER_PC = 200;
export const MAX_SCENE_NAME_LENGTH = 200;
export const MAX_PC_ID_LENGTH = 200;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readNames = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.length === 0) continue;
    if (entry.length > MAX_SCENE_NAME_LENGTH || names.includes(entry)) continue;
    names.push(entry);
    if (names.length >= MAX_HIDDEN_SCENES_PER_PC) break;
  }
  return names;
};

const readHidden = (value: unknown): Record<string, string[]> => {
  const hidden: Record<string, string[]> = {};
  if (!isObject(value)) return hidden;
  for (const [pcId, names] of Object.entries(value)) {
    if (Object.keys(hidden).length >= MAX_STORED_PCS) break;
    if (pcId.length === 0 || pcId.length > MAX_PC_ID_LENGTH) continue;
    const list = readNames(names);
    if (list.length > 0) hidden[pcId] = list;
  }
  return hidden;
};

/** Reads what was stored. Anything missing, unreadable or of the wrong type gives the default. */
export const parseObsOptions = (raw: string | null | undefined): ObsOptions => {
  if (!raw) return { ...DEFAULT_OBS_OPTIONS, hiddenScenes: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_OBS_OPTIONS, hiddenScenes: {} };
  }
  if (!isObject(parsed)) return { ...DEFAULT_OBS_OPTIONS, hiddenScenes: {} };
  return {
    keepScreenOn:
      typeof parsed.keepScreenOn === 'boolean'
        ? parsed.keepScreenOn
        : DEFAULT_OBS_OPTIONS.keepScreenOn,
    hiddenScenes: readHidden(parsed.hiddenScenes)
  };
};

export const serializeObsOptions = (options: ObsOptions): string =>
  JSON.stringify({
    keepScreenOn: options.keepScreenOn,
    hiddenScenes: readHidden(options.hiddenScenes)
  });

export const hiddenScenesFor = (options: ObsOptions, pcId: string | null | undefined): string[] =>
  pcId ? (options.hiddenScenes[pcId] ?? []) : [];

/** Hides or shows one scene for one PC. Other PCs are left as they were. */
export const withSceneHidden = (
  options: ObsOptions,
  pcId: string,
  scene: string,
  hidden: boolean
): ObsOptions => {
  if (!pcId || !scene) return options;
  const current = options.hiddenScenes[pcId] ?? [];
  const has = current.includes(scene);
  if (hidden === has) return options;
  const next = hidden ? [...current, scene] : current.filter((name) => name !== scene);
  const { [pcId]: _old, ...others } = options.hiddenScenes;
  return {
    ...options,
    hiddenScenes: readHidden(next.length > 0 ? { ...others, [pcId]: next } : others)
  };
};

export const withKeepScreenOn = (options: ObsOptions, keepScreenOn: boolean): ObsOptions =>
  options.keepScreenOn === keepScreenOn ? options : { ...options, keepScreenOn };

/** The scenes to draw: the hidden ones are left out, but the one on air always shows. */
export const visibleScenes = (
  scenes: readonly string[],
  hidden: readonly string[] | null | undefined,
  current: string
): string[] => {
  if (!hidden || hidden.length === 0) return [...scenes];
  return scenes.filter((scene) => scene === current || !hidden.includes(scene));
};

/** Every scene is hidden and none is on air, so the panel would show an empty list. */
export const allScenesHidden = (scenes: readonly string[], visible: readonly string[]): boolean =>
  scenes.length > 0 && visible.length === 0;

/** The screen stays on only while the OBS screen is open, the app is in front and it is allowed. */
export const shouldKeepAwake = (input: {
  panelOpen: boolean;
  appActive: boolean;
  enabled: boolean;
}): boolean => input.panelOpen && input.appActive && input.enabled;
