import type Database from "better-sqlite3";
import { toType, type TrackerEpisode } from "../../core/episodes";

// Fonctions du catalogue qui reçoivent la base en paramètre (utilisées par la migration et par les services).

export function setExternal(d: Database.Database, seriesId: number, service: string, value: unknown) {
  if (value == null || value === "") return;
  d.prepare("INSERT INTO external_ids (series_id, service, value) VALUES (?, ?, ?) ON CONFLICT(series_id, service) DO UPDATE SET value = EXCLUDED.value")
    .run(seriesId, service, String(value));
}

/** Écrit (ou met à jour) les épisodes d'une série fournis par un tracker ; supprime ceux que le tracker ne connaît plus et qui n'ont pas de fichier. */
export function saveEpisodes(d: Database.Database, seriesId: number, tracker: string, eps: TrackerEpisode[], opts: { prune?: boolean } = {}) {
  const up = d.prepare(`
    INSERT INTO episodes (series_id, season_number, episode_number, title, summary, runtime_min, episode_type, air_date, air_at_utc, tracker, tracker_episode_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(series_id, season_number, episode_number) DO UPDATE SET
      title = COALESCE(EXCLUDED.title, title), summary = COALESCE(EXCLUDED.summary, summary),
      runtime_min = COALESCE(EXCLUDED.runtime_min, runtime_min), episode_type = EXCLUDED.episode_type,
      air_date = EXCLUDED.air_date, air_at_utc = EXCLUDED.air_at_utc,
      tracker = EXCLUDED.tracker, tracker_episode_id = COALESCE(EXCLUDED.tracker_episode_id, tracker_episode_id)
  `);
  const keep = new Set<string>();
  for (const e of eps) {
    up.run(seriesId, e.season, e.number, e.title ?? null, e.summary ?? null, e.runtime ?? null, toType(e.type),
      e.airdate ?? (e.airstamp ? String(e.airstamp).slice(0, 10) : null), e.airstamp ?? null, tracker, e.trackerId != null ? String(e.trackerId) : null);
    keep.add(`${e.season}-${e.number}`);
  }
  if (opts.prune && eps.length) {
    const rows = d.prepare(`SELECT e.id, e.season_number s, e.episode_number n FROM episodes e WHERE e.series_id = ? AND e.tracker IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = e.id)`).all(seriesId) as any[];
    const del = d.prepare("DELETE FROM episodes WHERE id = ?");
    for (const r of rows) if (!keep.has(`${r.s}-${r.n}`)) del.run(r.id);
  }
  refreshSeasons(d, seriesId);
}

/** Reconstruit la table seasons d'une série depuis ses épisodes. */
export function refreshSeasons(d: Database.Database, seriesId: number) {
  d.prepare(`
    INSERT INTO seasons (series_id, season_number, episode_count, premiere_date, end_date)
    SELECT series_id, season_number, COUNT(*), MIN(air_date), MAX(air_date) FROM episodes
    WHERE series_id = ? AND tracker IS NOT NULL GROUP BY season_number
    ON CONFLICT(series_id, season_number) DO UPDATE SET episode_count = EXCLUDED.episode_count,
      premiere_date = EXCLUDED.premiere_date, end_date = EXCLUDED.end_date
  `).run(seriesId);
  d.prepare("DELETE FROM seasons WHERE series_id = ? AND season_number NOT IN (SELECT DISTINCT season_number FROM episodes WHERE series_id = ? AND tracker IS NOT NULL)")
    .run(seriesId, seriesId);
}

/** Section Plex (créée au besoin) d'un serveur ; renvoie son identifiant. */
export function ensureSectionSql(d: Database.Database, sourceId: number, plexKey: string, title?: string): number {
  const row = d.prepare("SELECT id FROM sections WHERE source_id = ? AND plex_key = ?").get(sourceId, plexKey) as any;
  if (row) return row.id;
  return Number(d.prepare("INSERT INTO sections (source_id, plex_key, title) VALUES (?, ?, ?)").run(sourceId, plexKey, title || `Section ${plexKey}`).lastInsertRowid);
}

export function definirSectionSql(d: Database.Database, seriesId: number, sourceId: number | null | undefined, plexKey: string | null) {
  if (!sourceId || !plexKey) return;
  d.prepare("UPDATE series SET section_id = ? WHERE id = ?").run(ensureSectionSql(d, sourceId, plexKey), seriesId);
}
