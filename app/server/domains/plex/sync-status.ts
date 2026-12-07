export interface SyncState { current: number; total: number; active: boolean; label?: string }

export const syncStatus: Record<string, SyncState> = {};

export function startSync(key: string, total: number, label: string) {
  syncStatus[key] = { current: 0, total, active: true, label };
}
export function stepSync(key: string, current: number) {
  const s = syncStatus[key];
  if (s) s.current = Math.min(current, s.total);
}
export function endSync(key: string) {
  if (syncStatus[key]) syncStatus[key].active = false;
}

/** Exécute fn sur les éléments par lots de `limit`, avec progression. */
export async function forEachBatch<T>(items: T[], limit: number, key: string | null, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += limit) {
    const chunk = items.slice(i, i + limit);
    await Promise.all(chunk.map(async (item, idx) => {
      if (key) stepSync(key, i + idx + 1);
      await fn(item);
    }));
  }
}
