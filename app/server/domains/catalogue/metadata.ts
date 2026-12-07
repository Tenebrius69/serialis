import { logError } from "../../http/http";
import { db, setShowFields, Show, sqlSeriePossedee } from "../../data/db";
import { saveEpisodes } from "../../data/catalog-core";
import { fromRaw, type TrackerEpisode } from "../../../core/episodes";
import * as tvmaze from "../../sources/tvmaze";
import * as betaseries from "../../sources/betaseries";
import * as anilist from "../../sources/anilist";
import { entriesFor, entryForId, type AnimeEntry, mainEntry } from "../../sources/animemap";

/** Enregistre les épisodes d'un résultat `fetchSeasonsInfo` (saisons + épisodes bruts) dans le catalogue. */
export function storeSeasonsInfo(seriesId: number, tracker: string, info: { episodes?: any[] } | null) {
  if (!info?.episodes) return;
  const eps = info.episodes.map(fromRaw).filter((e): e is TrackerEpisode => !!e);
  db.transaction(() => {
    saveEpisodes(db, seriesId, tracker, eps, { prune: true });
    db.prepare("UPDATE series SET tracker_synced_at = CURRENT_TIMESTAMP WHERE id = ?").run(seriesId);
  })();
}

/** Fiches AniList d'une série : instantané enregistré ; recalculé par la correspondance si la liaison est automatique ; sinon l'identifiant seul. */
export async function anilistEntriesOf(show: Show): Promise<AnimeEntry[]> {
  const row = db.prepare("SELECT value FROM external_ids WHERE series_id = ? AND service = 'anilist_entries'").get(show.id) as any;
  let saved: { auto?: boolean; entries?: AnimeEntry[] } = {};
  try { saved = JSON.parse(row?.value ?? "{}"); } catch { /* instantané illisible */ }
  if (saved.auto) {
    const fresh = await entriesFor(show);
    if (fresh.length) return fresh;
  }
  if (saved.entries?.length) return saved.entries;
  return show.anilist_id ? [await entryForId(Number(show.anilist_id))] : [];
}

/** Enregistre la liaison AniList (identifiant principal + fiches) ; `auto` = trouvée par la correspondance. */
export function storeAnilistLink(seriesId: number, entries: AnimeEntry[], auto: boolean) {
  db.prepare("INSERT INTO external_ids (series_id, service, value) VALUES (?, 'anilist_entries', ?) ON CONFLICT(series_id, service) DO UPDATE SET value = EXCLUDED.value")
    .run(seriesId, JSON.stringify({ auto, entries }));
  setShowFields(seriesId, { anilist_id: mainEntry(entries).id });
}

/** Rafraîchit épisodes et statut depuis AniList ; rien n'est changé si AniList ne répond pas (l'erreur est propagée). */
export async function refreshFromAnilist(show: Show, entries?: AnimeEntry[]) {
  const list = entries ?? await anilistEntriesOf(show);
  if (!list.length) return null;
  const r = await anilist.fetchAnilistEpisodes(list);
  db.transaction(() => {
    if (r.episodes.length) saveEpisodes(db, show.id, "anilist", r.episodes, { prune: true });
    db.prepare("UPDATE series SET tracker_synced_at = CURRENT_TIMESTAMP WHERE id = ?").run(show.id);
    setShowFields(show.id, { status: r.status });
  })();
  return { anilist_id: mainEntry(list).id, status: r.status, info: { episodes: r.episodes } };
}

/**
 * Rafraîchit statut + les épisodes d'une série depuis un tracker.
 * Renvoie null en cas d'échec (série introuvable ou service muet).
 */
export async function refreshFromTracker(show: Show, tracker: string, bsKey: string | null): Promise<any | null> {
  if (tracker === "anilist") return show.anilist_id ? refreshFromAnilist(show) : null;
  if (tracker === "betaseries") {
    if (!bsKey) return null;
    const id = await betaseries.ensureBetaSeriesId(show, bsKey);
    if (!id) return null;
    const info = await betaseries.fetchSeasonsInfo(id, bsKey);
    if (!info) return null;
    storeSeasonsInfo(show.id, "betaseries", info);
    return { betaseries_id: id, info };
  }
  const id = await tvmaze.ensureTvmazeId(show);
  if (!id) return null;
  const data = await tvmaze.fetchShow(id);
  if (!data) return null;
  const status = tvmaze.mapStatus(data.status);
  const info = await tvmaze.fetchSeasonsInfo(id);
  setShowFields(show.id, { tvmaze_id: id, status });
  storeSeasonsInfo(show.id, "tvmaze", info);
  return { tvmaze_id: id, status, info };
}

/** Métadonnées initiales d'une série qu'on ajoute (avant insertion en base). */
export async function lookupNewShow(title: string, year: number | undefined, tracker: string, bsKey: string | null, ids: { tvdb_id?: number | null; imdb_id?: string | null } = {}) {
  const out: { status: string; tvmaze_id: number | null; betaseries_id: number | null; info: any | null } =
    { status: "Unknown", tvmaze_id: null, betaseries_id: null, info: null };
  try {
    if (tracker === "betaseries" && bsKey) {
      const shows = await betaseries.searchShows(title, bsKey);
      const best = (year && shows.find((s: any) => String(s.creation) === String(year))) || shows[0];
      if (best) {
        out.status = best.status;
        out.betaseries_id = best.id;
        const info = await betaseries.fetchSeasonsInfo(best.id, bsKey);
        if (info) out.info = info;
      }
    } else {
      if (tracker === "plex") out.status = "Continuing";
      const found = await tvmaze.resolveShow({ title, year, tvdb_id: ids.tvdb_id, imdb_id: ids.imdb_id });
      if (found) {
        out.tvmaze_id = found.id;
        out.status = tvmaze.mapStatus(found.data.status);
        const info = await tvmaze.fetchSeasonsInfo(found.id);
        if (info) out.info = info;
      }
    }
  } catch (e) {
    logError("Recherche de métadonnées échouée", e);
  }
  return out;
}

export const countLibrary = () => (db.prepare(`SELECT COUNT(*) AS n FROM series s WHERE ${sqlSeriePossedee()}`).get() as any).n as number;
