import { setShowFields, Show } from "../data/db";
import { tvmazeFetch } from "./fetch";
import {
  API_TVMAZE, mapStatus as mapStatusCore, anneeCompatible, resolveShow as coreResolve, cheminsTvmaze, episodesAudit, resumeSaisons, ficheDepuis,
  type Resolved, type SerieATrouver, type Fiche,
} from "../../core/sources/tvmaze";

const API = API_TVMAZE;

export const mapStatus = mapStatusCore;

async function getJson(path: string) {
  const res = await tvmazeFetch(`${API}${path}`);
  return res.ok ? ((await res.json()) as any) : null;
}

export { anneeCompatible };
export type { Resolved };

/** Résolution d'une série (logique partagée dans core/sources/tvmaze.ts, lecture par node-fetch). */
export const resolveShow = (show: SerieATrouver): Promise<Resolved | null> => coreResolve(show, getJson);

/** Identifiant TVMaze de la série : connu, sinon recherche par `resolveShow` ; mémorisé en base. */
export async function ensureTvmazeId(show: Show): Promise<number | null> {
  if (show.tvmaze_id) return show.tvmaze_id;
  const id = (await resolveShow(show as any))?.id ?? null;
  if (id) {
    setShowFields(show.id, { tvmaze_id: id });
    show.tvmaze_id = id;
  }
  return id;
}

export const fetchShow = (id: number) => getJson(cheminsTvmaze.serie(id));
export const searchShows = (q: string) => getJson(cheminsTvmaze.recherche(q));
export const singleSearch = (q: string) => getJson(cheminsTvmaze.rechercheUnique(q));

/** Épisodes TVMaze au format commun de l'audit. */
export async function fetchAuditEpisodes(id: number) {
  return episodesAudit(await getJson(cheminsTvmaze.episodes(id)));
}

/** Résumé des saisons + épisodes bruts (format de `seasons_info`). */
export async function fetchSeasonsInfo(showId: number) {
  try {
    const [seasons, episodes] = await Promise.all([getJson(cheminsTvmaze.saisons(showId)), getJson(cheminsTvmaze.episodes(showId))]);
    return resumeSaisons(seasons, episodes);
  } catch {
    return null;
  }
}

export type { Fiche };

/** Fiche TVMaze (nom, année, nombre d'épisodes) trouvée par identifiant TVDB ou IMDb ; null si le site ne la connaît pas. */
export async function ficheParIdExterne(kind: "thetvdb" | "imdb", value: string | number): Promise<Fiche | null> {
  const d = await getJson(`/lookup/shows?${kind}=${encodeURIComponent(String(value))}`);
  if (!d?.id) return null;
  return ficheDepuis(d, await getJson(cheminsTvmaze.serieEtEpisodes(d.id)));
}
