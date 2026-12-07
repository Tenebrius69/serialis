import { extractPlexIds } from "../../../core/identifiants";
import * as tvmaze from "../../sources/tvmaze";
import { fetchMedia } from "../../sources/anilist";
import { entriesFor, mainEntry } from "../../sources/animemap";

export interface Suggestion { service: "tvmaze" | "anilist"; id: number; name: string; year: string | null; episodes: number; raison: string }

/** Propositions de fiche d'après les identifiants que Plex donne pour la série (3 au plus, sans doublon). Une erreur d'un site n'empêche pas les autres. */
export async function suggestionsFromPlex(metadata: any): Promise<Suggestion[]> {
  const ids = extractPlexIds(metadata);
  const out: Suggestion[] = [];
  const add = (s: Suggestion) => { if (!out.some((o) => o.service === s.service && o.id === s.id)) out.push(s); };
  if (ids.tvdb) {
    const f = await tvmaze.ficheParIdExterne("thetvdb", ids.tvdb).catch(() => null);
    if (f) add({ service: "tvmaze", ...f, raison: `TVDB ${ids.tvdb} donné par Plex` });
  }
  if (ids.imdb && /^tt\d{5,10}$/.test(ids.imdb)) {
    const f = await tvmaze.ficheParIdExterne("imdb", ids.imdb).catch(() => null);
    if (f) add({ service: "tvmaze", ...f, raison: `IMDb ${ids.imdb} donné par Plex` });
  }
  try {
    const entries = await entriesFor({ tvdb_id: ids.tvdb ?? null, tmdb_id: ids.tmdb ?? null, imdb_id: ids.imdb ?? null });
    if (entries.length) {
      const e = mainEntry(entries);
      const m = (await fetchMedia([e.id])).get(e.id);
      if (m) add({
        service: "anilist", id: e.id, name: m.title?.english || m.title?.romaji || `AniList ${e.id}`,
        year: String(m.seasonYear ?? m.startDate?.year ?? "") || null, episodes: m.episodes ?? 0,
        raison: ids.tvdb ? `TVDB ${ids.tvdb} donné par Plex` : ids.tmdb ? `TMDB ${ids.tmdb} donné par Plex` : `IMDb ${ids.imdb} donné par Plex`,
      });
    }
  } catch { /* AniList ou correspondance indisponible : les autres propositions restent */ }
  return out.slice(0, 3);
}
