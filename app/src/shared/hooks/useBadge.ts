import { useEffect, useSyncExternalStore } from "react";

/** Nombre de filtres actifs (et recherche en cours) par page, publié par chaque page pour les repères de la barre du bas. */
export interface Badge { n: number; q: boolean }
const NO_BADGE: Badge = { n: 0, q: false };
let badges: Record<string, Badge> = {};
const badgeSubs = new Set<() => void>();
export function usePublishBadge(id: string, n: number, q: boolean) {
  useEffect(() => {
    const o = badges[id];
    if (o && o.n === n && o.q === q) return;
    badges = { ...badges, [id]: { n, q } };
    badgeSubs.forEach((f) => f());
  }, [id, n, q]);
}
export function useBadge(id: string): Badge {
  return useSyncExternalStore((f) => { badgeSubs.add(f); return () => { badgeSubs.delete(f); }; }, () => badges[id] ?? NO_BADGE);
}
