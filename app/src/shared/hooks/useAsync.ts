import { useCallback, useEffect, useRef, useState } from "react";
import { errText } from "../utils";
import { DONNEES_EVENT } from "../events";

// ---------- Chargement asynchrone ----------
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const reload = useCallback(() => {
    const n = ++seq.current;
    setLoading(true); setError(null);
    fn().then((d) => { if (n === seq.current) setData(d); })
      .catch((e) => { if (n === seq.current) setError(errText(e)); })
      .finally(() => { if (n === seq.current) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); return () => { seq.current++; }; }, [reload]);
  // Version autonome : fin d'une synchronisation = les données locales ont changé (jamais émis sur Sérialis PC).
  useEffect(() => { window.addEventListener(DONNEES_EVENT, reload); return () => window.removeEventListener(DONNEES_EVENT, reload); }, [reload]);
  return { data, setData, error, loading, reload };
}
