import fs from "fs";
import path from "path";
import { DB_PATH } from "../../config";
import { identifiantClientPlex } from "./identifiant-client";
import { timedFetch } from "../../sources/fetch";

/** Dossier du cache disque des affiches. */
export const THUMB_DIR = path.join(path.dirname(path.resolve(DB_PATH)), "thumbs");

/** Efface les affiches en cache d'une série (l'affiche Plex a changé). */
export function purgeThumbs(seriesId: number) {
  try {
    for (const f of fs.readdirSync(THUMB_DIR)) if (f.startsWith(`${seriesId}-`)) fs.unlinkSync(path.join(THUMB_DIR, f));
  } catch { /* pas de cache : rien à effacer */ }
}

/**
 * URL de vignette à donner au navigateur : un chemin interne du serveur (le jeton Plex
 * ne quitte jamais le serveur), sauf si la vignette est déjà une URL complète.
 */
export function thumbUrl(show: { id?: number; thumb?: string | null }): string | null {
  const t = show.thumb;
  if (!t) return null;
  if (/^https?:/i.test(t)) return t;
  return show.id != null ? `/api/library/${show.id}/thumb` : null;
}

/** Fiche série renvoyée au navigateur, sans le jeton Plex. */
export function publicShow<T extends Record<string, any>>(show: T) {
  const { server_token, server_url, status_code, source_id, section_id, section_key, ...rest } = show;
  return { ...rest, thumb: thumbUrl(show as any) };
}


/** Appel à plex.tv. */
export async function plexTv(path: string, token?: string, init: any = {}) {
  const res = await timedFetch(`https://plex.tv/api/v2/${path}`, {
    ...init,
    headers: { Accept: "application/json", "X-Plex-Client-Identifier": identifiantClientPlex(), ...(token ? { "X-Plex-Token": token } : {}), ...init.headers },
  });
  return res.json() as Promise<any>;
}
