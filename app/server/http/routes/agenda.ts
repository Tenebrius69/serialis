import { Router } from "express";
import { db, queryShowsAgenda, sqlSerieAgenda, getTracker, getApiKey, Show } from "../../data/db";
import { ah, logError } from "../http";
import { thumbUrl } from "../../domains/plex/plex";
import { refreshFromTracker } from "../../domains/catalogue/metadata";
import { forEachBatch, startSync, endSync } from "../../domains/plex/sync-status";

export const agendaRouter = Router();

agendaRouter.get("/", (_req, res) => {
  const now = new Date();
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const start = new Date(now); start.setDate(now.getDate() - 90);
  const end = new Date(now); end.setDate(now.getDate() + 365);
  const year = String(now.getFullYear());

  // Épisodes datés dans la fenêtre ; épisodes sans date (prévisionnels) seulement pour une série en cours déjà active cette année.
  const rows = db.prepare(`
    SELECT e.id AS eid, e.tracker_episode_id AS epid, e.title, e.season_number, e.episode_number, e.air_date, e.air_at_utc, e.summary,
      EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = e.id) AS has_file,
      EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = e.id AND f.watched = 1) AS is_watched,
      (SELECT f.resolution FROM episode_files f WHERE f.episode_id = e.id AND f.resolution IS NOT NULL LIMIT 1) AS quality,
      s.id AS sid, s.rating_key, s.title AS show_title, s.thumb, so.owned AS src_owned, so.name AS src_name,
      (SELECT CAST(value AS INTEGER) FROM external_ids WHERE series_id = s.id AND service = 'tvmaze') AS tvmaze_id,
      (SELECT CAST(value AS INTEGER) FROM external_ids WHERE series_id = s.id AND service = 'betaseries') AS betaseries_id,
      (SELECT CAST(value AS INTEGER) FROM external_ids WHERE series_id = s.id AND service = 'anilist') AS anilist_id
    FROM episodes e JOIN series s ON s.id = e.series_id LEFT JOIN sources so ON so.id = s.source_id
    WHERE e.tracker IS NOT NULL AND ${sqlSerieAgenda()} AND (
      (e.air_date BETWEEN ? AND ?)
      OR (e.air_date IS NULL AND e.air_at_utc IS NULL AND s.status = 'continuing'
          AND EXISTS (SELECT 1 FROM episodes x WHERE x.series_id = s.id AND x.tracker IS NOT NULL AND substr(COALESCE(x.air_at_utc, x.air_date), 1, 4) = ?)))
  `).all(day(start), day(end), year) as any[];

  const agenda = rows.map((r) => ({
    id: r.epid, ratingKey: r.src_owned === 0 ? `ami:${r.sid}` : r.rating_key, ...(r.src_owned === 0 ? { chez: r.src_name ?? "" } : {}), showId: r.tvmaze_id, betaseriesId: r.betaseries_id, anilistId: r.anilist_id,
    showTitle: r.show_title, episodeTitle: r.title, season: r.season_number, number: r.episode_number,
    airdate: r.air_date, airstamp: r.air_at_utc ?? (r.air_date ? `${r.air_date}T12:00:00Z` : null),
    summary: r.summary, thumb: thumbUrl({ id: r.sid, thumb: r.thumb }), isPrevisional: !r.air_date && !r.air_at_utc,
    isDownloaded: !!r.has_file, isWatched: !!r.is_watched, quality: r.quality ?? undefined,
  }));
  const t = (a: any) => new Date(a.airstamp || a.airdate).getTime();
  res.json(agenda.sort((a, b) => t(a) - t(b)));
});

agendaRouter.post("/sync", ah(async (req, res) => {
  const onlyUnlinked = req.query.onlyUnlinked === "true";
  const globalTracker = getTracker("agenda");
  const bsKey = getApiKey("betaseries");
  const shows = onlyUnlinked
    ? queryShowsAgenda("WHERE NOT EXISTS (SELECT 1 FROM external_ids x WHERE x.series_id = s.id AND x.service IN ('tvmaze','betaseries','anilist')) ORDER BY s.id")
    : queryShowsAgenda("ORDER BY s.id");

  let syncedCount = 0, failedCount = 0;
  startSync("agenda-sync", shows.length, onlyUnlinked ? "Scan Séries Non Liées" : "Sync Agenda Global");
  try {
    await forEachBatch(shows, 5, "agenda-sync", async (show) => {
      const tracker = show.preferred_agent || (show.anilist_id && !show.tvmaze_id && !show.betaseries_id ? "anilist" : globalTracker);
      if (!(tracker === "betaseries" ? bsKey : tracker === "anilist" ? show.anilist_id : ["tvmaze", "default", "thetvdb", "plex"].includes(tracker))) return;
      try {
        (await refreshFromTracker(show, tracker === "betaseries" ? "betaseries" : tracker === "anilist" ? "anilist" : "tvmaze", bsKey)) ? syncedCount++ : failedCount++;
      } catch (e) {
        logError("Sync échouée", e);
        failedCount++;
      }
    });
  } finally {
    endSync("agenda-sync");
  }
  res.json({ success: true, syncedCount, failedCount });
}));
