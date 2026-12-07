// TVMaze : construction des requêtes, analyse des réponses, résolution d'une série. Aucune dépendance au réseau :
// la lecture JSON est injectée (`LireJson` : chemin relatif à l'API -> JSON ou null si le site ne connaît pas la ressource).
// Partagé par le serveur PC (node-fetch) et la PWA (fetch du navigateur).

export const API_TVMAZE = "https://api.tvmaze.com";
export type LireJson = (chemin: string) => Promise<any | null>;

export const mapStatus = (s: string) => (s === "Running" ? "Continuing" : s);

export const anneeDe = (d: any): number | null => (d?.premiered ? parseInt(String(d.premiered).slice(0, 4), 10) || null : null);

/** Année de la série compatible avec celle du site : ± 1 an ; série sans année = rien à contrôler ; année du site absente = refus. */
export function anneeCompatible(showYear: number | null | undefined, siteYear: number | null): boolean {
  if (!showYear) return true;
  if (!siteYear) return false;
  return Math.abs(showYear - siteYear) <= 1;
}

const normTitre = (t: unknown) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, "and").replace(/\(\d{4}\)\s*$/, "").replace(/[^\p{L}\p{N}]+/gu, "");
/** La recherche du site est approximative : sans le même titre (ou titre d'origine), pas de liaison automatique. */
export const memeTitre = (show: { title: string; original_title?: string | null }, site: any) => {
  const n = normTitre(site?.name);
  return !!n && (n === normTitre(show.title) || n === normTitre(show.original_title));
};

export const cheminsTvmaze = {
  serie: (id: number | string) => `/shows/${id}`,
  parTvdb: (id: number | string) => `/lookup/shows?thetvdb=${id}`,
  parImdb: (id: string) => `/lookup/shows?imdb=${encodeURIComponent(id)}`,
  recherche: (q: string) => `/search/shows?q=${encodeURIComponent(q)}`,
  rechercheUnique: (q: string) => `/singlesearch/shows?q=${encodeURIComponent(q)}`,
  episodes: (id: number | string) => `/shows/${id}/episodes`,
  saisons: (id: number | string) => `/shows/${id}/seasons`,
  serieEtEpisodes: (id: number | string) => `/shows/${id}?embed=episodes`,
};

export interface Resolved { id: number; data: any; via: "tvmaze" | "tvdb" | "imdb" | "titre" }
export interface SerieATrouver { tvmaze_id?: number | null; tvdb_id?: number | null; imdb_id?: string | null; title: string; original_title?: string | null; year?: number | null }

/**
 * Seul chemin de recherche d'une série sur TVMaze : identifiant TVMaze connu, puis TVDB, puis IMDb,
 * puis le titre EN DERNIER (et seulement si le titre est le même et l'année concorde). Ne modifie rien.
 * Une erreur de lecture est propagée ; « introuvable » donne null.
 */
export async function resolveShow(show: SerieATrouver, lire: LireJson): Promise<Resolved | null> {
  if (show.tvmaze_id) {
    const d = await lire(cheminsTvmaze.serie(show.tvmaze_id));
    if (d?.id) return { id: d.id, data: d, via: "tvmaze" };
  }
  if (show.tvdb_id) {
    const d = await lire(cheminsTvmaze.parTvdb(show.tvdb_id));
    if (d?.id) return { id: d.id, data: d, via: "tvdb" };
  }
  if (show.imdb_id) {
    const d = await lire(cheminsTvmaze.parImdb(show.imdb_id));
    if (d?.id) return { id: d.id, data: d, via: "imdb" };
  }
  const hits = (await lire(cheminsTvmaze.recherche(show.title))) as any[] | null;
  for (const h of (hits || []).slice(0, 5)) {
    if (h?.show?.id && memeTitre(show, h.show) && anneeCompatible(show.year, anneeDe(h.show))) return { id: h.show.id, data: h.show, via: "titre" };
  }
  return null;
}

/** Épisodes TVMaze (réponse brute de `/shows/ID/episodes`) au format commun de l'audit. */
export function episodesAudit(eps: any[] | null) {
  return (eps || []).map((e: any) => ({
    season: e.season, number: e.number, title: e.name, airdate: e.airdate, airstamp: e.airstamp,
    trackerId: e.id, type: e.type, summary: e.summary, runtime: e.runtime,
  }));
}

/** Résumé des saisons + épisodes bruts (format de `seasons_info`), à partir des réponses brutes ; null si l'une manque. */
export function resumeSaisons(seasons: any[] | null, episodes: any[] | null, now = new Date()) {
  if (!seasons || !episodes) return null;
  const summary = seasons.map((s: any) => {
    const eps = episodes.filter((e: any) => e.season === s.number);
    const aired = eps.filter((e: any) => e.airstamp && new Date(e.airstamp) <= now).length;
    let status = "future";
    if (s.premiereDate && new Date(s.premiereDate) <= now) {
      status = s.endDate && new Date(s.endDate) < now ? "past" : "current";
    }
    return { number: s.number, aired, total: s.episodeOrder || eps.length, status };
  });
  return { seasons: summary, episodes };
}

export interface Fiche { id: number; name: string; year: string | null; episodes: number }

/** Fiche (nom, année, nombre d'épisodes) à partir de la réponse de recherche par identifiant externe et de la série avec ses épisodes. */
export function ficheDepuis(d: any, full: any): Fiche | null {
  if (!d?.id) return null;
  return { id: d.id, name: d.name, year: d.premiered ? String(d.premiered).slice(0, 4) : null, episodes: Array.isArray(full?._embedded?.episodes) ? full._embedded.episodes.length : 0 };
}
