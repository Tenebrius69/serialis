import fs from "fs";
import path from "path";
import { DB_PATH } from "../config";
import { logError } from "../http/http";
import { timedFetch } from "./fetch";
import {
  URL_CORRESPONDANCE, OCTETS_MAX, parse, buildIndex, entriesFor as entriesForIx, entryForId as entryForIdIx, entriesAround as entriesAroundIx,
  compterConnues, mainEntry, type AnimeEntry, type Index, type IdsSerie, type Raw,
} from "../../core/sources/animemap";

/**
 * Correspondance des animes (Fribb / anime-lists) : relie TVDB, TMDB, IMDb aux identifiants AniList.
 * Licence du fichier non précisée : jamais dans le dépôt, seulement un cache local dans le dossier de données (ignoré par git).
 */
const MAP_URL = URL_CORRESPONDANCE;
const MAX_BYTES = OCTETS_MAX;
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const RETRY_AFTER_FAIL_MS = 10 * 60 * 1000;
const RECHECK_MS = 24 * 3600 * 1000;

export type { AnimeEntry };
export { mainEntry };

export const cachePath = () => path.join(path.dirname(path.resolve(DB_PATH)), "anime-map.json");

/** Point d'extension des essais : le téléchargement est remplaçable (l'hôte réel reste fixe dans le code). */
export const hooks = { download: downloadMap };

/** Télécharge le fichier : hôte fixe, https, 30 s, 20 Mo au plus, aucune redirection suivie. */
async function downloadMap(): Promise<string> {
  const res = await timedFetch(MAP_URL, { headers: { "User-Agent": "PlexSeriesPlanner/1.0", Accept: "application/json" } }, 30000, false);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const declared = Number(res.headers.get("content-length"));
  if (declared > MAX_BYTES) throw new Error("Fichier trop volumineux");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of res.body) {
    size += c.length;
    if (size > MAX_BYTES) throw new Error("Fichier trop volumineux");
    chunks.push(Buffer.from(c));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Écriture atomique : fichier temporaire puis renommage. */
function writeCache(text: string) {
  const f = cachePath(), tmp = `${f}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, f);
}

let memo: { index: Index; at: number } | null = null;
let failedAt = 0;
let pending: Promise<Index | null> | null = null;

async function load(): Promise<Index | null> {
  const f = cachePath();
  let local: Raw[] | null = null, age = Infinity;
  try { age = Date.now() - fs.statSync(f).mtimeMs; local = parse(fs.readFileSync(f, "utf8")); } catch { /* cache absent */ }
  if (local && age < MAX_AGE_MS) return buildIndex(local);
  if (Date.now() - failedAt > RETRY_AFTER_FAIL_MS || !local) {
    try {
      const text = await hooks.download();
      const fresh = parse(text);
      if (!fresh) throw new Error("Fichier invalide");
      try { writeCache(text); } catch (e) { logError("Correspondance des animes : cache non écrit", e); }
      failedAt = 0;
      return buildIndex(fresh);
    } catch (e) {
      failedAt = Date.now();
      logError("Correspondance des animes : téléchargement impossible", e);
    }
  }
  return local ? buildIndex(local) : null;
}

/** Index en mémoire, chargé à la demande ; null si la correspondance est absente et ne peut être téléchargée. */
async function getIndex(): Promise<Index | null> {
  if (memo && Date.now() - memo.at < RECHECK_MS) return memo.index;
  if (!memo && failedAt && Date.now() - failedAt < RETRY_AFTER_FAIL_MS) return null;
  pending ??= load().finally(() => { pending = null; });
  const ix = await pending;
  if (ix) memo = { index: ix, at: Date.now() };
  return ix;
}

/** Entrées d'animation d'une série Plex : TVDB, sinon TMDB, sinon IMDb ; films exclus ; vide si rien ou correspondance indisponible. */
export async function entriesFor(show: IdsSerie): Promise<AnimeEntry[]> {
  return entriesForIx(await getIndex(), show);
}

/** Saison et décalage connus pour un identifiant AniList (choix manuel) ; saison 1 sans décalage si absent de la correspondance. */
export async function entryForId(anilistId: number): Promise<AnimeEntry> {
  return entryForIdIx(await getIndex(), anilistId);
}

/** Pour les essais : oublie l'index en mémoire. */
export function resetAnimeMap() { memo = null; failedAt = 0; pending = null; }

/** Date du cache local (ISO) ou null s'il n'existe pas. Ne révèle pas le chemin. */
export function cacheUpdatedAt(): string | null {
  try { return fs.statSync(cachePath()).mtime.toISOString(); } catch { return null; }
}

/** Nombre de séries retrouvées dans la correspondance, SANS téléchargement : l'index vient de la mémoire ou du cache local, sinon 0. */
export function knownCount(shows: IdsSerie[]): number {
  let ix = memo?.index ?? null;
  if (!ix) {
    try { const l = parse(fs.readFileSync(cachePath(), "utf8")); if (l) { ix = buildIndex(l); memo = { index: ix, at: Date.now() }; } } catch { /* pas de cache */ }
  }
  return compterConnues(ix, shows);
}

/** Choix manuel d'une fiche : toutes les fiches de la même série (même TVDB, sinon même TMDB), films exclus ; la fiche seule si elle est inconnue. */
export async function entriesAround(anilistId: number): Promise<AnimeEntry[]> {
  return entriesAroundIx(await getIndex(), anilistId);
}
