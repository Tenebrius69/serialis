import type Database from "better-sqlite3";

/** Version du schéma du catalogue (table settings, clé schema_version). */
export const SCHEMA_VERSION = 5;

const DDL = `
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'plex',
  machine_id TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sections (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  plex_key TEXT NOT NULL,
  title TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'show',
  last_scanned_at TEXT, plex_updated_at INTEGER,
  UNIQUE (source_id, plex_key)
);
CREATE TABLE IF NOT EXISTS series (
  id INTEGER PRIMARY KEY,
  section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
  rating_key TEXT NOT NULL,
  title TEXT NOT NULL, original_title TEXT, sort_title TEXT,
  year INTEGER, summary TEXT, thumb TEXT,
  status TEXT CHECK (status IN ('continuing','ended','upcoming','canceled','unknown')) DEFAULT 'unknown',
  kind TEXT,
  network TEXT, language TEXT,
  first_air_date TEXT, last_air_date TEXT,
  preferred_tracker TEXT,
  streaming_url TEXT,
  plex_added_at INTEGER, plex_updated_at INTEGER,
  tracker_synced_at TEXT, audited_at TEXT,
  removed_at TEXT,
  added_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (section_id, rating_key)
);
CREATE TABLE IF NOT EXISTS external_ids (
  series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  service TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (series_id, service)
);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS series_categories (
  series_id INTEGER REFERENCES series(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (series_id, category_id)
);
CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY,
  series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL,
  episode_count INTEGER, premiere_date TEXT, end_date TEXT,
  UNIQUE (series_id, season_number)
);
CREATE TABLE IF NOT EXISTS episodes (
  id INTEGER PRIMARY KEY,
  series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL, episode_number INTEGER NOT NULL,
  absolute_number INTEGER,
  title TEXT, summary TEXT, runtime_min INTEGER,
  episode_type TEXT DEFAULT 'regular',
  air_date TEXT, air_at_utc TEXT,
  tracker TEXT,
  tracker_episode_id TEXT,
  UNIQUE (series_id, season_number, episode_number)
);
CREATE TABLE IF NOT EXISTS episode_files (
  id INTEGER PRIMARY KEY,
  episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  episode_end INTEGER,
  resolution TEXT,
  container TEXT,
  video_codec TEXT, video_profile TEXT, hdr TEXT,
  audio_codec TEXT, audio_channels INTEGER,
  framerate TEXT, bitrate_kbps INTEGER, size_bytes INTEGER, duration_ms INTEGER,
  watched INTEGER NOT NULL DEFAULT 0, plex_updated_at INTEGER,
  plex_rating_key TEXT,
  streams_read_at TEXT
);
CREATE TABLE IF NOT EXISTS file_streams (
  id INTEGER PRIMARY KEY,
  file_id INTEGER NOT NULL REFERENCES episode_files(id) ON DELETE CASCADE,
  stream_type TEXT NOT NULL CHECK (stream_type IN ('audio','subtitle')),
  language_code TEXT,
  codec TEXT,
  channels INTEGER,
  title TEXT,
  is_default INTEGER DEFAULT 0, is_forced INTEGER DEFAULT 0,
  is_sdh INTEGER DEFAULT 0,
  is_external INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY,
  source_id INTEGER REFERENCES sources(id), kind TEXT NOT NULL,
  started_at TEXT NOT NULL, finished_at TEXT,
  added INTEGER DEFAULT 0, modified INTEGER DEFAULT 0, removed INTEGER DEFAULT 0, failed INTEGER DEFAULT 0
);
-- PRIVÉE : jamais exposée par l'API
CREATE TABLE IF NOT EXISTS server_access (
  source_id INTEGER PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
  url TEXT NOT NULL, token TEXT NOT NULL
);
-- Sessions d'authentification : seul le hachage SHA-256 du jeton est conservé
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_seen_at TEXT NOT NULL,
  user_agent TEXT
);
-- Liaisons confirmées à la main (« C'est la bonne série ») : valables tant que la signature (liaison + raisons) ne change pas
CREATE TABLE IF NOT EXISTS link_confirmations (
  series_id INTEGER PRIMARY KEY REFERENCES series(id) ON DELETE CASCADE,
  signature TEXT NOT NULL, confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_file_streams_file ON file_streams(file_id);
CREATE INDEX IF NOT EXISTS idx_file_streams_lang ON file_streams(stream_type, language_code);
CREATE INDEX IF NOT EXISTS idx_episodes_series_date ON episodes(series_id, air_date);
CREATE INDEX IF NOT EXISTS idx_episodes_date ON episodes(air_date);
CREATE INDEX IF NOT EXISTS idx_series_section ON series(section_id);
CREATE INDEX IF NOT EXISTS idx_series_plex_updated ON series(plex_updated_at);
CREATE INDEX IF NOT EXISTS idx_external_ids_valeur ON external_ids(service, value);
CREATE INDEX IF NOT EXISTS idx_episode_files_episode ON episode_files(episode_id);
`;

const colonnes = (db: Database.Database, table: string) => new Set((db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name));

/** Colonnes ajoutées par la v3 (multi-Plex), par `ALTER TABLE ADD COLUMN` : sans perte, relançable. */
const COLONNES_V3: Array<[string, string, string]> = [
  ["sources", "owned", "INTEGER NOT NULL DEFAULT 1"],
  ["sources", "plex_owner", "TEXT"],
  ["sources", "origin", "TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('account','manual'))"],
  ["sources", "state", "TEXT NOT NULL DEFAULT 'actif' CHECK (state IN ('actif','acces_perdu','pause','retire'))"],
  ["sources", "fail_count", "INTEGER NOT NULL DEFAULT 0"],
  ["sources", "paused_until", "TEXT"],
  ["server_access", "connections", "TEXT"],
  ["server_access", "last_ok_at", "TEXT"],
  ["series", "source_id", "INTEGER REFERENCES sources(id) ON DELETE CASCADE"],
];

/** Migration v2 -> v3 : colonnes, `series.source_id` dénormalisé (rempli depuis la section, tenu à jour par triggers), index. */
export function migrerV3(db: Database.Database) {
  for (const [table, nom, def] of COLONNES_V3) {
    if (!colonnes(db, table).has(nom)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${nom} ${def}`);
  }
  db.exec(`
    UPDATE series SET source_id = (SELECT source_id FROM sections WHERE sections.id = series.section_id)
      WHERE source_id IS NULL AND section_id IS NOT NULL;
    DROP INDEX IF EXISTS idx_series_rating_key;
    CREATE INDEX IF NOT EXISTS idx_series_section_rk ON series(section_id, rating_key);
    CREATE INDEX IF NOT EXISTS idx_series_source ON series(source_id);
    CREATE TRIGGER IF NOT EXISTS trg_series_source_ins AFTER INSERT ON series WHEN NEW.section_id IS NOT NULL BEGIN
      UPDATE series SET source_id = (SELECT source_id FROM sections WHERE id = NEW.section_id) WHERE id = NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_series_source_upd AFTER UPDATE OF section_id ON series BEGIN
      UPDATE series SET source_id = (SELECT source_id FROM sections WHERE id = NEW.section_id) WHERE id = NEW.id;
    END;`);
}

/**
 * Migration v3 -> v4 : séries choisies une à une sur les serveurs d'amis (section + clé Plex ; aucune donnée de fichier).
 * Au premier passage seulement, les séries d'ami déjà synchronisées (sections cochées avant la v4) sont reprises comme choisies :
 * rien ne disparaît ; une section cochée mais jamais synchronisée n'a, elle, aucune série choisie. Relançable sans effet.
 */
export function migrerV4(db: Database.Database) {
  const neuve = !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ami_series_choisies'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS ami_series_choisies (
    section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
    rating_key TEXT NOT NULL,
    added_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (section_id, rating_key)
  );`);
  if (neuve) db.exec(`INSERT OR IGNORE INTO ami_series_choisies (section_id, rating_key)
    SELECT s.section_id, s.rating_key FROM series s JOIN sections sec ON sec.id = s.section_id JOIN sources so ON so.id = sec.source_id
    WHERE so.owned = 0 AND s.removed_at IS NULL`);
}

/** Migration v4 -> v5 : réglage « lecture autorisée » par serveur d'ami (désactivé par défaut). Relançable, sans perte. */
export function migrerV5(db: Database.Database) {
  if (!colonnes(db, "sources").has("lecture_autorisee")) db.exec("ALTER TABLE sources ADD COLUMN lecture_autorisee INTEGER NOT NULL DEFAULT 0");
}

export function createSchema(db: Database.Database) {
  db.pragma("foreign_keys = ON");
  db.exec(DDL);
  migrerV3(db);
  migrerV4(db);
  migrerV5(db);
  db.prepare("INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value")
    .run(String(SCHEMA_VERSION));
}
