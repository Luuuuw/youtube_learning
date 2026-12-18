import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJsonSync } from '@/lib/atomic-write';
import { DATA_DIR } from '@/lib/data-dir';

const FAVORITES_FILE = path.join(DATA_DIR, 'flashcard-favorites.json');

function readFavorites(): Map<string, string[]> {
  try {
    const entries = JSON.parse(fs.readFileSync(FAVORITES_FILE, 'utf8')) as Record<string, string[]>;
    return new Map(Object.entries(entries));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
    throw error;
  }
}

export function getFavoriteFlashcardIds(owner: string): Set<string> {
  return new Set(readFavorites().get(owner) ?? []);
}

export function setFlashcardFavorite(owner: string, id: string, favorite: boolean): void {
  const favorites = readFavorites();
  const ids = favorites.get(owner) ?? [];
  if (ids.includes(id) === favorite) return;

  const updated = favorite ? [id, ...ids] : ids.filter(savedId => savedId !== id);
  if (updated.length) favorites.set(owner, updated);
  else favorites.delete(owner);
  atomicWriteJsonSync(FAVORITES_FILE, Object.fromEntries(favorites));
}
