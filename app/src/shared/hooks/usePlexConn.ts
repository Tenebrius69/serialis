import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { loadLS, saveLS } from "../storage";

// ---------- Connexion Plex (jeton conservé dans le navigateur uniquement) ----------
export interface PlexConn { user: string | null; serverName: string | null; source: number | null }
const EMPTY: PlexConn = { user: null, serverName: null, source: null };
const KEY = "psp.plex";
const PLEX_EVENT = "psp-plex-conn";
let etatLu = 0;
/** Connexion mémorisée (nom du serveur seulement) ; clé ou adresse gardée par une ancienne version est oubliée. */
function lireConn(): PlexConn {
  const v = loadLS<Record<string, unknown>>(KEY, {});
  const c: PlexConn = { user: typeof v.user === "string" ? v.user : null, serverName: typeof v.serverName === "string" ? v.serverName : null, source: typeof v.source === "number" ? v.source : null };
  if ("accountToken" in v || "server_token" in v || "server_url" in v) saveLS(KEY, c);
  return c;
}
export function usePlexConn() {
  const [conn, setConn] = useState<PlexConn>(lireConn);
  // Toutes les parties affichées (étapes, boutons) partagent la connexion : un changement les prévient aussitôt.
  const ref = useRef(conn);
  useEffect(() => { const h = (e: Event) => { ref.current = (e as CustomEvent<PlexConn>).detail; setConn(ref.current); }; window.addEventListener(PLEX_EVENT, h); return () => window.removeEventListener(PLEX_EVENT, h); }, []);
  const update = useCallback((patch: Partial<PlexConn> | null) => {
    const n = patch === null ? EMPTY : { ...ref.current, ...patch };
    saveLS(KEY, n);
    window.dispatchEvent(new CustomEvent(PLEX_EVENT, { detail: n }));
  }, []);
  // La connexion est tenue par Sérialis : elle vaut sur tous les appareils, sans s'y reconnecter (état relu au plus toutes les 30 s).
  useEffect(() => {
    if (Date.now() - etatLu < 30000) return;
    etatLu = Date.now();
    api.plexStatus().then((s) => {
      const c = ref.current;
      if (!s.connected || typeof s.source !== "number") { if (c.source !== null) update(null); return; }
      if (c.source !== s.source || c.serverName !== s.name) update({ serverName: s.name ?? null, source: s.source });
    }).catch(() => { etatLu = 0; });
  }, [update]);
  const srv = useMemo(() => (conn.source !== null ? { source: conn.source } : null), [conn.source]);
  return { conn, update, srv };
}
