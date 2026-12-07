export type Plant = { name: string; needed: number; symbol: string };

/** Plants unlock as total calm minutes grow. Sorted by `needed`. */
export const PLANTS: readonly Plant[] = [
  { name: 'First Sprout', needed: 0, symbol: '🌱' },
  { name: 'Quiet Fern', needed: 1, symbol: '🌿' },
  { name: 'Lucky Clover', needed: 3, symbol: '🍀' },
  { name: 'Cherry Blossom', needed: 5, symbol: '🌸' },
  { name: 'Hibiscus', needed: 10, symbol: '🌺' },
  { name: 'Sunflower', needed: 15, symbol: '🌻' },
  { name: 'Old Oak', needed: 25, symbol: '🌳' },
  { name: 'Palm Shade', needed: 40, symbol: '🌴' },
  { name: 'Desert Calm', needed: 60, symbol: '🌵' },
  { name: 'Free Spirit', needed: 90, symbol: '🦋' },
  { name: 'After Rain', needed: 120, symbol: '🌈' },
  { name: 'Guiding Star', needed: 180, symbol: '⭐' },
];

export function gardenProgress(minutes: number) {
  const unlocked = PLANTS.filter((p) => minutes >= p.needed);
  const next = PLANTS.find((p) => minutes < p.needed) ?? null;
  const prevNeeded = unlocked[unlocked.length - 1]?.needed ?? 0;
  const progress = next ? (minutes - prevNeeded) / (next.needed - prevNeeded) : 1;
  return { unlockedCount: unlocked.length, next, progress, minutesToNext: next ? next.needed - minutes : 0 };
}
