import type Database from "better-sqlite3";
import type { Stockage, SaisonPlexSeule } from "../../core/stockage";
import { db, setShowFields } from "./db";
import { saveEpisodes, definirSectionSql } from "./catalog-core";

/** Saisons présentes dans Plex (au moins un fichier, saison 0 comprise) sans aucun épisode suivi par le site de dates (version synchrone, partagée avec le serveur). */
export function saisonsSeulementPlexSql(d: Database.Database, serieId: number): SaisonPlexSeule[] {
  return d.prepare(`
    SELECT e.season_number AS season, COUNT(f.id) AS files
    FROM episodes e JOIN episode_files f ON f.episode_id = e.id
    WHERE e.series_id = ?
      AND NOT EXISTS (SELECT 1 FROM episodes t WHERE t.series_id = e.series_id AND t.season_number = e.season_number AND t.tracker IS NOT NULL)
    GROUP BY e.season_number ORDER BY e.season_number`).all(serieId) as SaisonPlexSeule[];
}

/** Adaptateur SQLite du `Stockage` du cœur (serveur PC). Les appels better-sqlite3 sont synchrones : les promesses se résolvent sans quitter la boucle d'événements. */
export function stockageSqlite(d: Database.Database): Stockage {
  const st = {
    findEp: d.prepare("SELECT id FROM episodes WHERE series_id = ? AND season_number = ? AND episode_number = ?"),
    insEp: d.prepare("INSERT INTO episodes (series_id, season_number, episode_number, title, air_date, runtime_min) VALUES (?, ?, ?, ?, ?, ?)"),
    findFile: d.prepare("SELECT id, plex_updated_at, plex_rating_key FROM episode_files WHERE episode_id = ? ORDER BY id LIMIT 1"),
    insFile: d.prepare(`INSERT INTO episode_files (episode_id, resolution, container, video_codec, video_profile, hdr, audio_codec, audio_channels,
      framerate, bitrate_kbps, size_bytes, duration_ms, watched, plex_updated_at, plex_rating_key)
      VALUES (@episode_id, @resolution, @container, @video_codec, @video_profile, @hdr, @audio_codec, @audio_channels,
      @framerate, @bitrate_kbps, @size_bytes, @duration_ms, @watched, @plex_updated_at, @plex_rating_key)`),
    updFile: d.prepare(`UPDATE episode_files SET resolution=@resolution, container=@container, video_codec=@video_codec, video_profile=@video_profile,
      hdr=@hdr, audio_codec=@audio_codec, audio_channels=@audio_channels, framerate=@framerate, bitrate_kbps=@bitrate_kbps, size_bytes=@size_bytes,
      duration_ms=@duration_ms, watched=@watched, plex_updated_at=@plex_updated_at, plex_rating_key=@plex_rating_key,
      streams_read_at = CASE WHEN plex_updated_at IS @plex_updated_at AND plex_rating_key IS @plex_rating_key THEN streams_read_at ELSE NULL END
      WHERE id=@id`),
  };
  return {
    async transaction(fn) {
      // Déjà dans une transaction (appelant) : on s'y joint, l'appelant valide ou annule.
      if (d.inTransaction) return fn();
      d.exec("BEGIN");
      try { const r = await fn(); d.exec("COMMIT"); return r; } catch (e) { d.exec("ROLLBACK"); throw e; }
    },
    async episodesSuivisHorsSaison0(serieId) {
      return d.prepare("SELECT id, season_number, episode_number FROM episodes WHERE series_id = ? AND season_number > 0 AND tracker IS NOT NULL").all(serieId) as any[];
    },
    async trouverEpisode(serieId, saison, numero) { return st.findEp.get(serieId, saison, numero) as any; },
    async creerEpisode(serieId, e) {
      return Number(st.insEp.run(serieId, e.saison, e.numero, e.titre, e.dateDiffusion, e.dureeMin).lastInsertRowid);
    },
    async premierFichier(episodeId) { return st.findFile.get(episodeId) as any; },
    async creerFichier(episodeId, info) { st.insFile.run({ ...info, episode_id: episodeId }); },
    async majFichier(fichierId, info) { st.updFile.run({ ...info, id: fichierId }); },
    async fichiersDeSerie(serieId) {
      return d.prepare("SELECT f.id, f.episode_id FROM episode_files f JOIN episodes e ON e.id = f.episode_id WHERE e.series_id = ?").all(serieId) as any[];
    },
    async supprimerFichier(fichierId) { d.prepare("DELETE FROM episode_files WHERE id = ?").run(fichierId); },
    async supprimerEpisodesOrphelins(serieId) {
      d.prepare("DELETE FROM episodes WHERE series_id = ? AND tracker IS NULL AND season_number > 0 AND NOT EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = episodes.id)").run(serieId);
    },
    async saisonsSeulementPlex(serieId) { return saisonsSeulementPlexSql(d, serieId); },
    async ecrireEpisodesSite(serieId, tracker, episodes, opts) { saveEpisodes(d, serieId, tracker, episodes, opts); },
    async definirSection(serieId, sourceId, plexKey) { definirSectionSql(d, serieId, sourceId, plexKey); },
    async marquerAudite(serieId) { d.prepare("UPDATE series SET audited_at = CURRENT_TIMESTAMP WHERE id = ?").run(serieId); },
    async majSerie(serieId, champs) { setShowFields(serieId, champs); },
    async donneesIdentification() {
      return {
        series: d.prepare(`SELECT s.id, s.rating_key, s.title, s.year, s.thumb, s.kind, sec.title AS section_title,
          (SELECT signature FROM link_confirmations lc WHERE lc.series_id = s.id) AS confirmed_sig
          FROM series s LEFT JOIN sections sec ON sec.id = s.section_id WHERE s.removed_at IS NULL ORDER BY s.title COLLATE NOCASE`).all() as any[],
        externes: d.prepare("SELECT series_id, service, value FROM external_ids").all() as any[],
        categories: d.prepare("SELECT sc.series_id, c.name FROM series_categories sc JOIN categories c ON c.id = sc.category_id").all() as any[],
        episodes: (d.prepare(`SELECT e.series_id, e.season_number, e.tracker IS NOT NULL AS tracked, COALESCE(e.air_date, e.air_at_utc) AS date,
          (SELECT COUNT(*) FROM episode_files f WHERE f.episode_id = e.id) AS files FROM episodes e WHERE e.season_number > 0`).all() as any[])
          .map((r) => ({ ...r, tracked: !!r.tracked })),
      };
    },
  };
}

/** Stockage du serveur PC (base SQLite ouverte par data/db.ts). */
export const stockage: Stockage = stockageSqlite(db);
