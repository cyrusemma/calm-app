import AsyncStorage from '@react-native-async-storage/async-storage';

import { deserializeTray, SavedTray, serializeTray } from '@/features/sand/savedTray';
import { CreationMeta, useCalmStore } from '@/store/useCalmStore';

/**
 * Sand creations kept in the garden. The list (small) lives in the app store;
 * each tray's sand (around 150 KB) is stored under its own key so saving one
 * never rewrites the others.
 */

/** Each tray is about 150 KB; keep well inside phone storage limits. */
const MAX_CREATIONS = 16;
const key = (id: string) => `calm:creation:${id}`;

export async function keepCreation(tray: SavedTray): Promise<CreationMeta> {
  const meta: CreationMeta = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    sandType: tray.sandType,
    objectCount: tray.objects.length,
  };
  await AsyncStorage.setItem(key(meta.id), serializeTray(tray));
  const { creations, addCreation, removeCreation } = useCalmStore.getState();
  // Keep the collection to a sensible size: let the oldest go.
  for (const old of creations.slice(MAX_CREATIONS - 1)) {
    removeCreation(old.id);
    AsyncStorage.removeItem(key(old.id)).catch(() => {});
  }
  addCreation(meta);
  return meta;
}

export async function loadCreation(id: string): Promise<SavedTray | null> {
  const text = await AsyncStorage.getItem(key(id));
  return text ? deserializeTray(text) : null;
}

export async function deleteCreation(id: string) {
  useCalmStore.getState().removeCreation(id);
  await AsyncStorage.removeItem(key(id));
}
