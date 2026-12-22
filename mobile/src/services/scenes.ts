import type { LauncherItem } from '../types/launcher';

/**
 * Scenes: a named list of tiles that launch one after another, such as "Stream" opening OBS,
 * Discord and a music player. Scenes live only on the phone and reuse the normal launch message
 * for each tile, so the PC checks every one against its own list of allowed apps and sites.
 * Kept free of React Native so it can be unit tested.
 */
export const SCENES_STORAGE_KEY = 'tapbridge_scenes_v1';
export const MAX_SCENES = 8;
export const MAX_SCENE_ITEMS = 12;
export const MAX_SCENE_DELAY_MS = 10_000;
export const MAX_SCENE_NAME_LENGTH = 20;
export const SCENE_DELAY_CHOICES_MS = [0, 500, 1000, 3000] as const;
export const DEFAULT_SCENE_DELAY_MS = 1000;

export type Scene = { id: string; name: string; itemIds: string[]; delayMs: number };
export type SceneDraft = { name: string; itemIds: string[]; delayMs: number };

export type SceneResult = { ok: true; scenes: Scene[] } | { ok: false; error: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const cleanName = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** Returns a clean copy of `scene`, or throws when it is not a usable scene. */
export const validateScene = (scene: unknown): Scene => {
  if (!isObject(scene)) throw new Error('Scene must be an object');
  const { id, name, itemIds, delayMs } = scene;
  if (typeof id !== 'string' || id.length === 0) throw new Error('Scene needs an id');
  if (typeof name !== 'string') throw new Error('Scene needs a name');
  const cleaned = cleanName(name);
  if (cleaned.length === 0) throw new Error('Enter a scene name');
  if (cleaned.length > MAX_SCENE_NAME_LENGTH) {
    throw new Error(`Use ${MAX_SCENE_NAME_LENGTH} characters or fewer`);
  }
  if (!Array.isArray(itemIds) || itemIds.length === 0) throw new Error('Pick at least one tile');
  if (itemIds.length > MAX_SCENE_ITEMS) {
    throw new Error(`A scene can open up to ${MAX_SCENE_ITEMS} tiles`);
  }
  if (itemIds.some((item) => typeof item !== 'string' || item.length === 0)) {
    throw new Error('Scene tiles must be tile ids');
  }
  if (
    typeof delayMs !== 'number' ||
    !Number.isInteger(delayMs) ||
    delayMs < 0 ||
    delayMs > MAX_SCENE_DELAY_MS
  ) {
    throw new Error(`Wait must be 0 to ${MAX_SCENE_DELAY_MS} ms`);
  }
  return { id, name: cleaned, itemIds: [...new Set(itemIds as string[])], delayMs };
};

export type SceneRunPlan = {
  /** Tiles to launch, in scene order. */
  run: LauncherItem[];
  /** Ids in the scene whose tile has since been deleted. */
  missingIds: string[];
  delayMs: number;
};

export const planSceneRun = (scene: Scene, items: readonly LauncherItem[]): SceneRunPlan => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const run: LauncherItem[] = [];
  const missingIds: string[] = [];
  for (const id of scene.itemIds) {
    const item = byId.get(id);
    if (item) run.push(item);
    else missingIds.push(id);
  }
  return { run, missingIds, delayMs: scene.delayMs };
};

export type SceneRunResult = { launched: string[]; failed: string[] };

/**
 * Launches each tile in order, waiting `plan.delayMs` between tiles (not after the last). One tile
 * failing or throwing does not stop the rest.
 */
export const runScene = async (
  plan: SceneRunPlan,
  launch: (item: LauncherItem) => Promise<boolean>,
  sleep: (ms: number) => Promise<void>
): Promise<SceneRunResult> => {
  const launched: string[] = [];
  const failed: string[] = [];
  for (let index = 0; index < plan.run.length; index += 1) {
    const item = plan.run[index];
    let ok = false;
    try {
      ok = await launch(item);
    } catch {
      ok = false;
    }
    (ok ? launched : failed).push(item.id);
    if (plan.delayMs > 0 && index < plan.run.length - 1) await sleep(plan.delayMs);
  }
  return { launched, failed };
};

/** "Launched 3 of 4. Failed: Discord". `total` counts every tile in the scene, deleted ones too. */
export const sceneResultMessage = (
  result: SceneRunResult,
  items: readonly LauncherItem[],
  total: number
): string => {
  const names = new Map(items.map((item) => [item.id, item.name]));
  const failedNames = result.failed.map((id) => names.get(id) ?? 'a tile');
  const removed = total - result.launched.length - result.failed.length;
  if (removed > 0) failedNames.push(`${removed} removed ${removed === 1 ? 'tile' : 'tiles'}`);
  const base = `Launched ${result.launched.length} of ${total}`;
  return failedNames.length > 0 ? `${base}. Failed: ${failedNames.join(', ')}` : base;
};

/** Reads saved scenes. Bad or duplicate entries are dropped; bad JSON gives an empty list. */
export const parseStoredScenes = (raw: string): Scene[] => {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const scenes: Scene[] = [];
  for (const entry of data) {
    try {
      const scene = validateScene(entry);
      if (seen.has(scene.id)) continue;
      seen.add(scene.id);
      scenes.push(scene);
    } catch {
      // Skip a record that no longer validates so one bad entry cannot hide the rest.
    }
    if (scenes.length >= MAX_SCENES) break;
  }
  return scenes;
};

export const addScene = (scenes: readonly Scene[], draft: SceneDraft, id: string): SceneResult => {
  if (scenes.length >= MAX_SCENES) {
    return { ok: false, error: `You can have up to ${MAX_SCENES} scenes` };
  }
  let scene: Scene;
  try {
    scene = validateScene({ id, ...draft });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Invalid scene' };
  }
  const taken = scenes.some((existing) => existing.name.toLowerCase() === scene.name.toLowerCase());
  if (taken) return { ok: false, error: 'A scene with that name already exists' };
  return { ok: true, scenes: [...scenes, scene] };
};

export const removeScene = (scenes: readonly Scene[], id: string): Scene[] =>
  scenes.filter((scene) => scene.id !== id);

/** Takes a deleted tile out of every scene; a scene left with no tiles is removed. */
export const removeItemFromScenes = (scenes: readonly Scene[], itemId: string): Scene[] =>
  scenes.flatMap((scene) => {
    if (!scene.itemIds.includes(itemId)) return [scene];
    const itemIds = scene.itemIds.filter((id) => id !== itemId);
    return itemIds.length > 0 ? [{ ...scene, itemIds }] : [];
  });
