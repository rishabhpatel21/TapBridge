import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { LauncherGroup, LauncherItem } from '../types/launcher';
import { useLauncherItems } from '../hooks/useLauncherItems';
import { useLauncherGroups } from '../hooks/useLauncherGroups';
import { GroupResult, reassignItemsFromGroup } from '../services/launcherGroups';
import { useScenes } from '../hooks/useScenes';
import type { Scene, SceneDraft, SceneResult } from '../services/scenes';
import type { Screen } from '../types/ws';

type LauncherItemsContextValue = {
  items: LauncherItem[];
  loading: boolean;
  addItem: (item: LauncherItem) => Promise<void>;
  upsertItem: (item: LauncherItem) => Promise<void>;
  updateItem: (item: LauncherItem) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
  reorderItems: (items: LauncherItem[]) => Promise<void>;
  groups: LauncherGroup[];
  addGroup: (name: string) => Promise<GroupResult>;
  renameGroup: (id: string, name: string) => Promise<GroupResult>;
  /** Removes a group; its tiles move to the first remaining group. */
  removeGroup: (id: string) => Promise<GroupResult>;
  moveGroup: (from: number, to: number) => Promise<void>;
  scenes: Scene[];
  addScene: (draft: SceneDraft) => Promise<SceneResult>;
  updateScene: (id: string, draft: SceneDraft) => Promise<SceneResult>;
  refreshPlacements: (pcId: string, screens: readonly Screen[]) => Promise<void>;
  removeScene: (id: string) => Promise<void>;
};

const LauncherItemsContext = createContext<LauncherItemsContextValue | undefined>(undefined);

export const LauncherItemsProvider = ({ children }: { children: React.ReactNode }) => {
  const value = useLauncherItems();
  const groupState = useLauncherGroups();
  const { groups, addGroup, renameGroup, removeGroup, moveGroup } = groupState;
  const { scenes, addScene, updateScene, removeScene, forgetItem, refreshPlacements } = useScenes();
  const { items, reorderItems } = value;

  const removeItemAndScenes = useCallback(
    async (id: string) => {
      await value.removeItem(id);
      await forgetItem(id);
    },
    [value, forgetItem]
  );

  const removeGroupAndMoveItems = useCallback(
    async (id: string): Promise<GroupResult> => {
      const result = await removeGroup(id);
      if (result.ok) {
        await reorderItems(reassignItemsFromGroup(items, id, result.groups[0].id));
      }
      return result;
    },
    [removeGroup, reorderItems, items]
  );

  const memo = useMemo(
    () => ({
      groups,
      addGroup,
      renameGroup,
      removeGroup: removeGroupAndMoveItems,
      moveGroup,
      items: value.items,
      loading: value.loading,
      addItem: value.addItem,
      upsertItem: value.upsertItem,
      updateItem: value.updateItem,
      removeItem: removeItemAndScenes,
      scenes,
      addScene,
      updateScene,
      refreshPlacements,
      removeScene,
      reorderItems: value.reorderItems
    }),
    [
      value,
      groups,
      addGroup,
      renameGroup,
      removeGroupAndMoveItems,
      moveGroup,
      scenes,
      addScene,
      updateScene,
      refreshPlacements,
      removeScene,
      removeItemAndScenes
    ]
  );

  return <LauncherItemsContext.Provider value={memo}>{children}</LauncherItemsContext.Provider>;
};

export const useLauncherItemsContext = () => {
  const ctx = useContext(LauncherItemsContext);
  if (!ctx) {
    throw new Error('useLauncherItemsContext must be used within LauncherItemsProvider');
  }
  return ctx;
};
