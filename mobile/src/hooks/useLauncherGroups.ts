import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LauncherGroup } from '../types/launcher';
import {
  DEFAULT_GROUPS,
  GROUPS_STORAGE_KEY,
  GroupResult,
  addGroup,
  moveGroup,
  parseStoredGroups,
  removeGroup,
  renameGroup
} from '../services/launcherGroups';
import { createId } from '../utils/id';

export type GroupActions = {
  groups: LauncherGroup[];
  addGroup: (name: string) => Promise<GroupResult>;
  renameGroup: (id: string, name: string) => Promise<GroupResult>;
  removeGroup: (id: string) => Promise<GroupResult>;
  moveGroup: (from: number, to: number) => Promise<void>;
};

/** Saved launcher groups. Starts from Work, Games and Media, then follows the owner's edits. */
export const useLauncherGroups = (): GroupActions => {
  const [groups, setGroups] = useState<LauncherGroup[]>(DEFAULT_GROUPS);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(GROUPS_STORAGE_KEY)
      .then((raw) => {
        const stored = raw ? parseStoredGroups(raw) : null;
        if (mounted && stored) setGroups(stored);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const persist = useCallback(async (next: LauncherGroup[]) => {
    setGroups(next);
    await AsyncStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(next));
  }, []);

  const apply = useCallback(
    async (result: GroupResult): Promise<GroupResult> => {
      if (result.ok) await persist(result.groups);
      return result;
    },
    [persist]
  );

  return {
    groups,
    addGroup: (name) => apply(addGroup(groups, name, createId())),
    renameGroup: (id, name) => apply(renameGroup(groups, id, name)),
    removeGroup: (id) => apply(removeGroup(groups, id)),
    moveGroup: (from, to) => persist(moveGroup(groups, from, to))
  };
};
