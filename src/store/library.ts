import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

const KEY = 'scanvault:library';
export type Item = { id: string; name: string; uri: string; size: number; pages: number; createdAt: number };

type S = {
  items: Item[];
  load: () => Promise<void>;
  add: (i: Omit<Item, 'id' | 'createdAt'>) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

function isItem(value: unknown): value is Item {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string'
    && typeof item.name === 'string'
    && typeof item.uri === 'string'
    && typeof item.size === 'number'
    && Number.isFinite(item.size)
    && typeof item.pages === 'number'
    && Number.isFinite(item.pages)
    && typeof item.createdAt === 'number'
    && Number.isFinite(item.createdAt);
}

const persist = (items: Item[]) => AsyncStorage.setItem(KEY, JSON.stringify(items));

export const useLibrary = create<S>((set, get) => ({
  items: [],
  load: async () => {
    const stored = await AsyncStorage.getItem(KEY);
    if (stored === null) {
      set({ items: [] });
      return;
    }
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) throw new Error('The saved PDF library has an invalid format.');
    const items = parsed.filter(isItem);
    if (items.length !== parsed.length) throw new Error('The saved PDF library contains invalid entries.');
    set({ items });
  },
  add: async (i) => {
    const items = [{ ...i, id: String(Date.now()), createdAt: Date.now() }, ...get().items];
    await persist(items);
    set({ items });
  },
  remove: async (id) => {
    const it = get().items.find((x) => x.id === id);
    if (it) await FileSystem.deleteAsync(it.uri, { idempotent: true });
    const items = get().items.filter((x) => x.id !== id);
    await persist(items);
    set({ items });
  },
}));
