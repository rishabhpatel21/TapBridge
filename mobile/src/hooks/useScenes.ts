import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SCENES_STORAGE_KEY,
  Scene,
  SceneDraft,
  SceneResult,
  addScene,
  parseStoredScenes,
  refreshScenesPlacements,
  removeItemFromScenes,
  removeScene,
  updateScene
} from '../services/scenes';
import type { Screen } from '../types/ws';
import { createId } from '../utils/id';

export type SceneActions = {
  scenes: Scene[];
  addScene: (draft: SceneDraft) => Promise<SceneResult>;
  /** Saves an edit to the scene `id`, keeping its place in the list. */
  updateScene: (id: string, draft: SceneDraft) => Promise<SceneResult>;
  removeScene: (id: string) => Promise<void>;
  /** Takes a deleted tile out of every scene. */
  forgetItem: (itemId: string) => Promise<void>;
  /** Brings every scene's remembered screen numbers and sizes up to date; saves once, if needed. */
  refreshPlacements: (pcId: string, screens: readonly Screen[]) => Promise<void>;
};

/** Saved scenes, kept on this phone only. */
export const useScenes = (): SceneActions => {
  const [scenes, setScenes] = useState<Scene[]>([]);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(SCENES_STORAGE_KEY)
      .then((raw) => {
        if (mounted && raw) setScenes(parseStoredScenes(raw));
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const persist = useCallback(async (next: Scene[]) => {
    setScenes(next);
    await AsyncStorage.setItem(SCENES_STORAGE_KEY, JSON.stringify(next));
  }, []);

  const add = useCallback(
    async (draft: SceneDraft): Promise<SceneResult> => {
      const result = addScene(scenes, draft, createId());
      if (result.ok) await persist(result.scenes);
      return result;
    },
    [scenes, persist]
  );

  const update = useCallback(
    async (id: string, draft: SceneDraft): Promise<SceneResult> => {
      const result = updateScene(scenes, id, draft);
      if (result.ok) await persist(result.scenes);
      return result;
    },
    [scenes, persist]
  );

  const remove = useCallback((id: string) => persist(removeScene(scenes, id)), [scenes, persist]);

  const forgetItem = useCallback(
    async (itemId: string) => {
      const next = removeItemFromScenes(scenes, itemId);
      if (next.length !== scenes.length || next.some((scene, i) => scene !== scenes[i])) {
        await persist(next);
      }
    },
    [scenes, persist]
  );

  const refreshPlacements = useCallback(
    async (pcId: string, screens: readonly Screen[]) => {
      const next = refreshScenesPlacements(scenes, pcId, screens);
      if (next !== scenes) await persist(next);
    },
    [scenes, persist]
  );

  return {
    scenes,
    addScene: add,
    updateScene: update,
    removeScene: remove,
    forgetItem,
    refreshPlacements
  };
};
