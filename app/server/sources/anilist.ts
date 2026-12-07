import { HttpError } from "../http/http";
import { timedFetch } from "./fetch";
import type { AnimeEntry } from "./animemap";
import { ErreurSource } from "../../core/sources/erreur";
import {
  API_ANILIST, donneesGql, fetchMedia as fetchMediaCore, fetchAnilistEpisodes as episodesCore, searchAnilist as searchCore, fetchTrailer as trailerCore,
  type Gql, type AnilistMedia, type AnilistResult, type AnilistHit,
} from "../../core/sources/anilist";

export { episodesOf } from "../../core/sources/anilist";
export type { AnilistMedia, AnilistResult, AnilistHit };

/** AniList (GraphQL public, lecture sans clé) : le serveur fournit le transport (espacement, 429) ; la logique est dans core/sources/anilist.ts. */
const MIN_GAP_MS = 2500; // environ 24 appels par minute, sous la limite documentée

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastCall = 0;
let queue: Promise<unknown> = Promise.resolve();
/** Pour les essais : espacement réduit. */
export const tuning = { gapMs: MIN_GAP_MS };

/** Un appel GraphQL, espacé des précédents ; 429 : attente de Retry-After (au plus 60 s) puis nouvel essai. Une erreur est propagée. */
export function gql<T = any>(query: string, variables: Record<string, unknown>, retries = 2): Promise<T> {
  const run = async (): Promise<T> => {
    const wait = lastCall + tuning.gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const res = await timedFetch(API_ANILIST, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "PlexSeriesPlanner/1.0" },
      body: JSON.stringify({ query, variables }),
    }, 15000, false);
    if (res.status === 429 && retries > 0) {
      const ra = parseInt(res.headers.get("Retry-After") || "", 10);
      await sleep(Math.min(Number.isFinite(ra) ? ra * 1000 : 5000, 60000));
      lastCall = Date.now();
      return gql<T>(query, variables, retries - 1);
    }
    if (!res.ok) throw new HttpError(502, "AniList n'a pas répondu");
    try { return donneesGql<T>(await res.json()); } catch (e) { throw avecHttp(e); }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

/** Les erreurs du cœur (ErreurSource) redeviennent des HttpError : mêmes statuts et messages qu'avant. */
const avecHttp = (e: unknown) => (e instanceof ErreurSource ? new HttpError(e.status, e.message) : e);
const surServeur = async <T>(f: () => Promise<T>): Promise<T> => { try { return await f(); } catch (e) { throw avecHttp(e); } };
const transport: Gql = gql;

/** Une fiche par identifiant (lots de 50). Les identifiants inconnus d'AniList sont absents du résultat. */
export const fetchMedia = (ids: number[]) => surServeur(() => fetchMediaCore(transport, ids));
/** Épisodes numérotés pour coller à Plex. Lève HttpError 404 / 502 : l'appelant ne change alors rien. */
export const fetchAnilistEpisodes = (entries: AnimeEntry[]) => surServeur(() => episodesCore(transport, entries));
/** Recherche manuelle (10 résultats au plus). */
export const searchAnilist = (q: string) => surServeur(() => searchCore(transport, q));
/** Identifiant YouTube de la bande-annonce d'une fiche AniList, sinon null. */
export const fetchTrailer = (anilistId: number) => surServeur(() => trailerCore(transport, anilistId));
