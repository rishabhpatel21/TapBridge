import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LauncherItem } from '../types/launcher';
import {
  parseStoredItems,
  removeLauncherItem,
  updateLauncherItem,
  upsertLauncherItem
} from '../services/launcherItems';

const STORAGE_KEY = 'tapbridge_launcher_items_v1';
// A fresh install starts empty; the owner adds their own apps and links.
const EMPTY_ITEMS: LauncherItem[] = [];

export const useLauncherItems = () => {
  const [items, setItems] = useState<LauncherItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!mounted) return;
        const stored = raw ? parseStoredItems(raw) : null;
        if (stored) {
          setItems(stored);
        } else {
          setItems(EMPTY_ITEMS);
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(EMPTY_ITEMS));
        }
      } catch {
        setItems(EMPTY_ITEMS);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    load();
    return () => {
      mounted = false;
    };
  }, []);

  const persist = useCallback(async (next: LauncherItem[]) => {
    setItems(next);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);

  const addItem = useCallback(
    async (item: LauncherItem) => {
      await persist([...items, item]);
    },
    [items, persist]
  );

  const upsertItem = useCallback(
    async (item: LauncherItem) => {
      await persist(upsertLauncherItem(items, item));
    },
    [items, persist]
  );

  const updateItem = useCallback(
    async (item: LauncherItem) => {
      await persist(updateLauncherItem(items, item));
    },
    [items, persist]
  );

  const removeItem = useCallback(
    async (id: string) => {
      await persist(removeLauncherItem(items, id));
    },
    [items, persist]
  );

  const reorderItems = useCallback(
    async (next: LauncherItem[]) => {
      await persist(next);
    },
    [persist]
  );

  return {
    items,
    loading,
    addItem,
    upsertItem,
    updateItem,
    removeItem,
    reorderItems
  };
};
