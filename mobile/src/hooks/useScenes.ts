import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SCENES_STORAGE_KEY,
  Scene,
  SceneDraft,
  SceneResult,
  addScene,
  parseStoredScenes,
  removeItemFromScenes,
  removeScene
} from '../services/scenes';
import { createId } from '../utils/id';

export type SceneActions = {
  scenes: Scene[];
  addScene: (draft: SceneDraft) => Promise<SceneResult>;
  removeScene: (id: string) => Promise<void>;
  /** Takes a deleted tile out of every scene. */
  forgetItem: (itemId: string) => Promise<void>;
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

  return { scenes, addScene: add, removeScene: remove, forgetItem };
};
