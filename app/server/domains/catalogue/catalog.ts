import { db, Show, SQL_SERVICES_CORRESPONDANCE } from "../../data/db";
import { legacyStatus } from "../../../core/statuts";
import { thumbUrl } from "../plex/plex";
import { HttpError } from "../../http/http";
import { assemblerAudits, type LigneAudit, type LigneFlux } from "../../../core/audits";
import { saisonsSeulementPlexSql } from "../../data/stockage-sqlite";
import { ensureSectionSql, definirSectionSql } from "../../data/catalog-core";

/** Source du serveur désigné par (url, jeton) : créée au besoin, nom provisoire (le vrai nom vient de bootstrapSources). */
export function ensureSource(url: string, token: string): number {
  const found = db.prepare("SELECT source_id FROM server_access WHERE url = ?").get(url) as any;
  if (found) {
    db.prepare("UPDATE server_access SET token = chiffrer_jeton(?) WHERE source_id = ? AND dechiffrer_jeton(token) <> ?").run(token, found.source_id, token);
    return found.source_id;
  }
  const n = (db.prepare("SELECT COUNT(*) n FROM sources").get() as any).n;
  let name = n === 0 ? "Serveur Plex" : `Serveur Plex ${n + 1}`;
  while (db.prepare("SELECT 1 FROM sources WHERE name = ?").get(name)) name += "*";
  const id = Number(db.prepare("INSERT INTO sources (name, kind) VALUES (?, 'plex')").run(name).lastInsertRowid);
  db.prepare("INSERT INTO server_access (source_id, url, token) VALUES (?, ?, chiffrer_jeton(?))").run(id, url, token);
  return id;
}

export interface Access { source_id: number; url: string; token: string }

/**
 * Accès (url, jeton) ENREGISTRÉ à utiliser pour une requête sortante.
 * Le navigateur ne donne qu'un numéro de serveur (source), jamais une adresse ni un jeton ;
 * le jeton vient toujours de server_access. Sans indication : le premier serveur enregistré.
 */
export function resolveAccessOpt(hint?: unknown): Access | null {
  const all = db.prepare("SELECT source_id, url, dechiffrer_jeton(token) AS token FROM server_access WHERE source_id IN (SELECT id FROM sources WHERE owned = 1) ORDER BY source_id").all() as Access[];
  if (hint === undefined || hint === null || hint === "") return all[0] ?? null;
  const found = all.find((a) => String(a.source_id) === String(hint));
  if (!found) throw new HttpError(400, "Serveur non enregistré");
  return found;
}

export function resolveAccess(hint?: unknown): Access {
  const a = resolveAccessOpt(hint);
  if (!a) throw new HttpError(400, "Aucun serveur Plex enregistré");
  return a;
}

export const ensureSection = (sourceId: number, plexKey: string, title?: string): number => ensureSectionSql(db, sourceId, plexKey, title);

export const setSeriesSection = (seriesId: number, sourceId: number | null | undefined, plexKey: string | null) =>
  definirSectionSql(db, seriesId, sourceId, plexKey);

/** Accès (url, jeton) du premier serveur connu ou null. */
export function defaultAccess(): { source_id: number; url: string; token: string } | null {
  return (db.prepare("SELECT source_id, url, dechiffrer_jeton(token) AS token FROM server_access WHERE source_id IN (SELECT id FROM sources WHERE owned = 1) ORDER BY source_id LIMIT 1").get() as any) ?? null;
}

const SQL_EPISODES = `
  SELECT e.series_id, e.season_number s, e.episode_number n, e.title, e.air_date, e.air_at_utc,
    f.resolution, f.watched, f.container, f.video_codec, f.hdr, f.audio_codec, f.audio_channels, f.id fid, f.streams_read_at
  FROM episodes e
  LEFT JOIN episode_files f ON f.id = (SELECT MIN(id) FROM episode_files WHERE episode_id = e.id)
  WHERE e.tracker IS NOT NULL`;

/** Résultat d'audit (forme historique + champs techniques) lu depuis episodes + episode_files ; l'assemblage est dans core/audits.ts. */
export function buildAudits(shows: Show[]): any[] {
  if (!shows.length) return [];
  const rows = shows.length === 1
    ? db.prepare(`${SQL_EPISODES} AND e.series_id = ? ORDER BY e.season_number, e.episode_number`).all(shows[0].id)
    : db.prepare(`${SQL_EPISODES} ORDER BY e.series_id, e.season_number, e.episode_number`).all();
  const sRows = shows.length === 1
    ? db.prepare(`SELECT fs.file_id, fs.stream_type, fs.language_code, fs.codec, fs.is_forced, fs.is_sdh, fs.is_external FROM file_streams fs
        JOIN episode_files f ON f.id = fs.file_id JOIN episodes e ON e.id = f.episode_id WHERE e.series_id = ?`).all(shows[0].id)
    : db.prepare("SELECT file_id, stream_type, language_code, codec, is_forced, is_sdh, is_external FROM file_streams").all();
  return ajouterDisponibleChez(assemblerAudits(shows, rows as LigneAudit[], sRows as LigneFlux[], (show) => thumbUrl(show)));
}

/**
 * Règle B2 : un épisode absent chez le propriétaire mais présent chez un ami ACTIF reste manquant (isDownloaded faux)
 * et reçoit `disponibleChez: [{ source, nom, qualite? }]`. Correspondance : identifiant externe de série, puis saison et numéro.
 * Champ additif : absent quand rien ne correspond, et aucune requête quand aucun ami n'est actif (réponses inchangées).
 */
export function ajouterDisponibleChez<T extends { id: number; seasons: { episodes: any[] }[] }>(audits: T[]): T[] {
  if (!audits.length || !db.prepare("SELECT 1 FROM sources WHERE owned = 0 AND state = 'actif' LIMIT 1").get()) return audits;
  const rows = db.prepare(`SELECT DISTINCT xo.series_id sid, e.season_number s, e.episode_number n, so.id source,
      COALESCE(NULLIF(so.name, ''), so.plex_owner) nom, f.resolution qualite
    FROM external_ids xo
    JOIN external_ids xa ON xa.service = xo.service AND xa.value = xo.value AND xa.series_id <> xo.series_id
    JOIN series sa ON sa.id = xa.series_id AND sa.removed_at IS NULL
    JOIN sources so ON so.id = sa.source_id AND so.owned = 0 AND so.state = 'actif'
    JOIN episodes e ON e.series_id = sa.id
    JOIN episode_files f ON f.id = (SELECT MIN(id) FROM episode_files WHERE episode_id = e.id)
    WHERE xo.service IN ${SQL_SERVICES_CORRESPONDANCE} AND xo.series_id IN (SELECT value FROM json_each(?))
    ORDER BY so.id`).all(JSON.stringify(audits.map((a) => a.id))) as any[];
  if (!rows.length) return audits;
  const parCle = new Map<string, { source: number; nom: string; qualite?: string }[]>();
  for (const r of rows) {
    const cle = `${r.sid}-${r.s}-${r.n}`;
    const liste = parCle.get(cle) ?? [];
    if (!liste.some((x) => x.source === r.source)) liste.push({ source: r.source, nom: r.nom, ...(r.qualite ? { qualite: r.qualite } : {}) });
    parCle.set(cle, liste);
  }
  for (const a of audits) {
    for (const saison of a.seasons) {
      for (const ep of saison.episodes) {
        const liste = !ep.isDownloaded && parCle.get(`${a.id}-${ep.season}-${ep.number}`);
        if (liste) ep.disponibleChez = liste;
      }
    }
  }
  return audits;
}

export { legacyStatus };

/** Saisons présentes dans Plex (au moins un fichier, saison 0 comprise) sans aucun épisode suivi par le site de dates. */
export const plexOnlySeasons = (seriesId: number) => saisonsSeulementPlexSql(db, seriesId);
