import Database from "better-sqlite3";
import { DB_PATH } from "../config";
import { createSchema } from "./schema";
import { migrateLegacy } from "./migrate";
import { cheminCle, enregistrerFonctionsSql, migrerJetons, ouvrirCoffre } from "./coffre-jetons";
import { setExternal } from "./catalog-core";
import { legacyStatus, normalizeStatus } from "../../core/statuts";

export const db = new Database(DB_PATH);
// Coffre des jetons Plex : clé dans un fichier hors base (SERIALIS_CLE_FICHIER, sinon serialis.cle à côté de la base)
export const coffre = ouvrirCoffre(cheminCle(DB_PATH));
enregistrerFonctionsSql(db, coffre);
// WAL : les écritures n'attendent plus un fsync par requête (actualisations et audits en masse) et les lectures ne sont plus bloquées.
db.pragma("journal_mode = WAL");
db.pragma("synchronous = NORMAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plex_token TEXT,
    server_url TEXT,
    username TEXT,
    client_id TEXT
  );

  CREATE TABLE IF NOT EXISTS library (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rating_key TEXT UNIQUE,
    title TEXT,
    year INTEGER,
    thumb TEXT,
    summary TEXT,
    tvmaze_id INTEGER,
    betaseries_id INTEGER,
    tmdb_id INTEGER,
    tvdb_id INTEGER,
    trakt_id INTEGER,
    status TEXT,
    seasons_info TEXT,
    server_url TEXT,
    server_token TEXT,
    preferred_agent TEXT,
    streaming_url TEXT,
    audit_data TEXT,
    last_audit_at DATETIME,
    original_title TEXT,
    added_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    service TEXT UNIQUE,
    api_key TEXT,
    secret_key TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS audit_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data TEXT,
    tracker TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  INSERT OR IGNORE INTO settings (key, value) VALUES ('primary_tracker', 'plex');
  INSERT OR IGNORE INTO settings (key, value) VALUES ('primary_tracker_library', 'plex');
  INSERT OR IGNORE INTO settings (key, value) VALUES ('primary_tracker_agenda', 'tvmaze');
  INSERT OR IGNORE INTO settings (key, value) VALUES ('primary_tracker_audit', 'plex');
`);

// Migration : colonnes ajoutées au fil des versions (rien n'est journalisé sur une base neuve, sans donnée)
const journalMigration = (message: string) => { if (db.prepare("SELECT 1 FROM library LIMIT 1").get()) console.log(message); };
const LIBRARY_COLUMNS: Array<[string, string]> = [
  ["seasons_info", "TEXT"], ["server_url", "TEXT"], ["server_token", "TEXT"],
  ["betaseries_id", "INTEGER"], ["tmdb_id", "INTEGER"], ["tvdb_id", "INTEGER"], ["trakt_id", "INTEGER"],
  ["preferred_agent", "TEXT"], ["streaming_url", "TEXT"], ["audit_data", "TEXT"],
  ["last_audit_at", "DATETIME"], ["original_title", "TEXT"], ["imdb_id", "TEXT"],
];
const existing = new Set((db.prepare("PRAGMA table_info(library)").all() as any[]).map((c) => c.name));
for (const [name, type] of LIBRARY_COLUMNS) {
  if (existing.has(name)) continue;
  db.exec(`ALTER TABLE library ADD COLUMN ${name} ${type}`);
  journalMigration(`Migration : colonne ${name} ajoutée à library`);
}

createSchema(db);
// Colonne « favorite » de series : 1 = favorite (bandeau « Prochaines sorties » du Planning)
if (!(db.prepare("PRAGMA table_info(series)").all() as any[]).some((c) => c.name === "favorite")) {
  db.exec("ALTER TABLE series ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0");
  journalMigration("Migration : colonne favorite ajoutée à series");
}
// Colonne « numbering » de series : NULL = comparaison saison par saison, 'absolute' = numérotation continue
if (!(db.prepare("PRAGMA table_info(series)").all() as any[]).some((c) => c.name === "numbering")) {
  db.exec("ALTER TABLE series ADD COLUMN numbering TEXT");
  journalMigration("Migration : colonne numbering ajoutée à series");
}
migrateLegacy(db);
migrerJetons(db, coffre);
// Ancienne clé et ancienne adresse Plex (table d'origine, réglage du cadre) : effacées, la connexion Plex les remplace.
if (db.prepare("SELECT 1 FROM settings WHERE key = 'catalog_migrated_from_library'").get()) {
  db.pragma("secure_delete = ON");
  const n = db.transaction(() => db.prepare("UPDATE library SET server_url = NULL, server_token = NULL WHERE server_url IS NOT NULL OR server_token IS NOT NULL").run().changes
    + db.prepare("DELETE FROM users").run().changes + db.prepare("DELETE FROM settings WHERE key = 'plex_web_url'").run().changes)();
  // Une seule fois : compacter pour qu'aucune trace ne reste dans les pages libérées du fichier.
  if (n) { db.exec("VACUUM"); db.pragma("wal_checkpoint(TRUNCATE)"); }
}

export type Show = Record<string, any>;

/**
 * Fiche série « à l'ancienne » (mêmes champs que l'ancienne table library), calculée depuis le catalogue.
 * server_url / server_token ne servent qu'en interne : publicShow() les retire avant toute réponse.
 */
const SHOW_SQL = `
  SELECT s.id, s.rating_key, s.title, s.year, s.thumb, s.summary, s.original_title,
    CAST((SELECT value FROM external_ids WHERE series_id = s.id AND service = 'tvmaze') AS INTEGER) AS tvmaze_id,
    CAST((SELECT value FROM external_ids WHERE series_id = s.id AND service = 'betaseries') AS INTEGER) AS betaseries_id,
    CAST((SELECT value FROM external_ids WHERE series_id = s.id AND service = 'anilist') AS INTEGER) AS anilist_id,
    CAST((SELECT value FROM external_ids WHERE series_id = s.id AND service = 'tmdb') AS INTEGER) AS tmdb_id,
    CAST((SELECT value FROM external_ids WHERE series_id = s.id AND service = 'tvdb') AS INTEGER) AS tvdb_id,
    CAST((SELECT value FROM external_ids WHERE series_id = s.id AND service = 'trakt') AS INTEGER) AS trakt_id,
    (SELECT value FROM external_ids WHERE series_id = s.id AND service = 'imdb') AS imdb_id,
    s.status AS status_code, s.preferred_tracker AS preferred_agent, s.numbering, s.streaming_url,
    s.added_at, s.favorite, s.audited_at AS last_audit_at, s.removed_at, s.section_id,
    sec.plex_key AS section_key, sec.title AS section_title, so.name AS source_name, so.id AS source_id,
    (SELECT COUNT(*) FROM episodes e WHERE e.series_id = s.id AND e.air_date IS NOT NULL AND e.air_date <= date('now')
       AND NOT EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = e.id)) AS missing_count,
    sa.url AS server_url, dechiffrer_jeton(sa.token) AS server_token
  FROM series s
  LEFT JOIN sections sec ON sec.id = s.section_id
  LEFT JOIN server_access sa ON sa.source_id = COALESCE(sec.source_id, (SELECT MIN(source_id) FROM server_access))
  LEFT JOIN sources so ON so.id = sa.source_id`;

const withStatus = (r: Show): Show => ({ ...r, status: legacyStatus(r.status_code) });

/**
 * Isolation des sources (exigence 17, étape E7) : une seule règle pour toutes les lectures de l'interface.
 * Visible = série sans source (fiche ancienne) ou d'une source à l'état « actif » ; une source en pause, en accès perdu ou retirée disparaît.
 * Possédée = visible ET du serveur du propriétaire : collection, comptes, agenda et audits « manquants » ne portent que sur celles-là.
 */
export const sqlSerieVisible = (a = "s") =>
  `(${a}.source_id IS NULL OR EXISTS (SELECT 1 FROM sources vx WHERE vx.id = ${a}.source_id AND vx.state = 'actif'))`;
export const sqlSeriePossedee = (a = "s") =>
  `(${a}.source_id IS NULL OR EXISTS (SELECT 1 FROM sources vx WHERE vx.id = ${a}.source_id AND vx.state = 'actif' AND vx.owned = 1))`;

/** Identifiants externes qui font correspondre une série du propriétaire et une série d'ami (règle B2, étape E7). */
export const SQL_SERVICES_CORRESPONDANCE = "('tvdb','tmdb','imdb','anilist')";

/**
 * Agenda / Planning (décision du 2026-11-27) : séries du propriétaire + séries d'amis visibles (sources actives), sans doublon.
 * Une série d'ami est écartée si une série du serveur du propriétaire, ou d'un autre ami déjà retenu (plus petit identifiant), partage un identifiant externe ou une fiche liée.
 */
export const SQL_SERVICES_FICHES = "('tvdb','tmdb','imdb','anilist','tvmaze','betaseries')";
export const sqlSerieAgenda = (a = "s") =>
  `(${sqlSerieVisible(a)} AND (${sqlSeriePossedee(a)} OR (${a}.removed_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM external_ids xa JOIN external_ids xo ON xo.service = xa.service AND xo.value = xa.value AND xo.series_id <> xa.series_id
      JOIN series so ON so.id = xo.series_id AND so.removed_at IS NULL AND ${sqlSerieVisible("so")}
      LEFT JOIN sources sx ON sx.id = so.source_id
    WHERE xa.series_id = ${a}.id AND xa.service IN ${SQL_SERVICES_FICHES}
      AND (sx.id IS NULL OR sx.owned = 1 OR so.id < ${a}.id)))))`;

/** Ajoute le filtre de source à une clause « WHERE … » ou « ORDER BY … » d'appelant. */
const filtrer = (filtre: string, where: string) =>
  /^\s*WHERE\s/i.test(where) ? `WHERE ${filtre} AND ${where.replace(/^\s*WHERE\s/i, "")}` : `WHERE ${filtre} ${where}`;

/** Séries visibles (possédées et amis actifs). */
export function queryShows(where = "", ...params: unknown[]): Show[] {
  return (db.prepare(`${SHOW_SQL} ${filtrer(sqlSerieVisible(), where)}`).all(...params) as Show[]).map(withStatus);
}
/** Séries du serveur du propriétaire seulement (collection, agenda, audits, comptes). */
export function queryShowsPossedees(where = "", ...params: unknown[]): Show[] {
  return (db.prepare(`${SHOW_SQL} ${filtrer(sqlSeriePossedee(), where)}`).all(...params) as Show[]).map(withStatus);
}
/** Séries suivies par l'Agenda (propriétaire + amis actifs sans doublon). */
export function queryShowsAgenda(where = "", ...params: unknown[]): Show[] {
  return (db.prepare(`${SHOW_SQL} ${filtrer(sqlSerieAgenda(), where)}`).all(...params) as Show[]).map(withStatus);
}
export const getShowById = (id: string | number) => queryShows("WHERE s.id = ?", id)[0];
/** Par clé Plex : serveur du propriétaire seulement (les clés ne sont pas uniques entre serveurs ; ces routes agissent sur son Plex). */
export const getShowByKey = (key: string) => queryShowsPossedees("WHERE s.rating_key = ?", key)[0];
export const allShows = () => queryShowsPossedees("ORDER BY s.id");

/** Séries avec les catégories (Bibliothèque). */
export function libraryList(): Show[] {
  const cats = new Map<number, string[]>();
  for (const r of db.prepare("SELECT sc.series_id id, c.name FROM series_categories sc JOIN categories c ON c.id = sc.category_id ORDER BY c.name").all() as any[]) {
    if (!cats.has(r.id)) cats.set(r.id, []);
    cats.get(r.id)!.push(r.name);
  }
  // Séries d'amis : champ `partage` ajouté seulement sur elles (réponse inchangée sans ami) ; hors des comptes « ma collection ».
  const amis = new Set((db.prepare("SELECT s.id FROM series s JOIN sources so ON so.id = s.source_id WHERE so.owned = 0").all() as any[]).map((r) => r.id));
  return queryShows("ORDER BY s.added_at DESC, s.id DESC")
    .map((s) => ({ ...s, categories: cats.get(s.id) ?? [], ...(amis.has(s.id) ? { partage: true } : {}) }));
}

/** Tracker principal pour un usage (library | agenda | audit), « plex » par défaut. */
export function getTracker(kind: "library" | "agenda" | "audit"): string {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(`primary_tracker_${kind}`) as any;
  return row?.value || "plex";
}

export function getApiKey(service: string): string | null {
  const row = db.prepare("SELECT api_key FROM api_keys WHERE service = ?").get(service) as any;
  return row?.api_key || null;
}

const ID_FIELDS: Record<string, string> = {
  tvmaze_id: "tvmaze", betaseries_id: "betaseries", anilist_id: "anilist", tmdb_id: "tmdb", tvdb_id: "tvdb", trakt_id: "trakt", imdb_id: "imdb",
};
const PLAIN_FIELDS: Record<string, string> = {
  title: "title", year: "year", thumb: "thumb", summary: "summary", original_title: "original_title",
  streaming_url: "streaming_url", favorite: "favorite", preferred_agent: "preferred_tracker", last_audit_at: "audited_at", kind: "kind", numbering: "numbering",
};

/** Met à jour une série avec les noms de champs historiques (identifiants -> external_ids, statut normalisé…). */
export function setShowFields(id: number, fields: Record<string, unknown>) {
  const sets: string[] = [], vals: unknown[] = [];
  // Nouvelle liaison : le type (animation, prise de vues réelles…) lu pour l'ancienne n'est plus valable.
  if ("tvmaze_id" in fields && !("kind" in fields)) {
    const old = (db.prepare("SELECT value FROM external_ids WHERE series_id = ? AND service = 'tvmaze'").get(id) as any)?.value;
    if (String(old ?? "") !== String(fields.tvmaze_id ?? "")) fields = { ...fields, kind: null };
  }
  for (const [k, v] of Object.entries(fields)) {
    if (ID_FIELDS[k]) setExternal(db, id, ID_FIELDS[k], v);
    else if (k === "status") { sets.push("status = ?"); vals.push(normalizeStatus(v)); }
    else if (PLAIN_FIELDS[k]) { sets.push(`${PLAIN_FIELDS[k]} = ?`); vals.push(v ?? null); }
  }
  if (sets.length) db.prepare(`UPDATE series SET ${sets.join(", ")} WHERE id = ?`).run(...vals as any[], id);
}
