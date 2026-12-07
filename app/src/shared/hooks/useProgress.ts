import { useEffect, useState } from "react";
import { api } from "../api";
import type { SyncState } from "../api";

/** Progression des synchronisations ; interrogation uniquement quand `enabled`, arrêtée au démontage. */
export function useProgress(enabled: boolean, filter?: (key: string) => boolean) {
  const [state, setState] = useState<Record<string, SyncState>>({});
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    const tick = () => api.progress().then((s) => { if (!stop) setState(s); }).catch(() => {});
    tick();
    const t = setInterval(tick, 1000);
    return () => { stop = true; clearInterval(t); };
  }, [enabled]);
  const all = Object.entries(state) as [string, SyncState][];
  return all.filter(([k, s]) => s.active && (!filter || filter(k)));
}
