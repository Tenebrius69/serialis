import type Database from "better-sqlite3";
import { saveEpisodes, setExternal } from "./catalog-core";
import { fromRaw, rawEpisodesOf, rawTracker, type TrackerEpisode } from "../../core/episodes";
import { normalizeStatus } from "../../core/statuts";

const FLAG = "catalog_migrated_from_library";
const safeJson = (s: unknown) => { try { return s ? JSON.parse(String(s)) : null; } catch { return null; } };

/**
 * Migration idempotente `library` -> séries, identifiants externes, saisons, épisodes, fichiers.
 * `library` est conservée telle quelle (lecture seule : plus rien n'y est écrit).
 */
export function migrateLegacy(d: Database.Database) {
  if ((d.prepare("SELECT value FROM settings WHERE key = ?").get(FLAG) as any)?.value === "1") return;
  const rows = d.prepare("SELECT * FROM library ORDER BY id").all() as any[];
  const t0 = Date.now();

  // Totaux AVANT (séries, épisodes distincts issus de seasons_info et de audit_data)
  const before = new Set<string>();
  let skipped = 0;
  const parsed = rows.map((r) => {
    const info = safeJson(r.seasons_info), audit = safeJson(r.audit_data);
    const infoEps = rawEpisodesOf(info);
    const auditEps: any[] = (audit?.seasons || []).flatMap((s: any) => (s.episodes || []).map((e: any) => ({ ...e, season: e.season ?? s.season })));
    for (const e of infoEps) { const n = fromRaw(e); if (n) before.add(`${r.id}-${n.season}-${n.number}`); else skipped++; }
    for (const e of auditEps) if (e.number != null) before.add(`${r.id}-${e.season}-${e.number}`);
    return { r, infoEps, auditEps, audit };
  });

  const run = d.transaction(() => {
    // 1. Sources (une par couple url+jeton distinct) : nom provisoire, jamais l'adresse
    const sourceByAccess = new Map<string, number>();
    const mkSource = d.prepare("INSERT INTO sources (name, kind) VALUES (?, 'plex')");
    const mkAccess = d.prepare("INSERT INTO server_access (source_id, url, token) VALUES (?, ?, ?)");
    for (const r of rows) {
      if (!r.server_url || !r.server_token) continue;
      const k = `${r.server_url}\n${r.server_token}`;
      if (sourceByAccess.has(k)) continue;
      const n = sourceByAccess.size + 1;
      const id = Number(mkSource.run(n === 1 ? "Serveur Plex" : `Serveur Plex ${n}`).lastInsertRowid);
      mkAccess.run(id, r.server_url, r.server_token);
      sourceByAccess.set(k, id);
    }
    const sectionCache = new Map<string, number>();
    const mkSection = d.prepare("INSERT INTO sections (source_id, plex_key, title) VALUES (?, ?, ?)");

    const insSeries = d.prepare(`
      INSERT INTO series (section_id, rating_key, title, original_title, year, summary, thumb, status, preferred_tracker, streaming_url, added_at, audited_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insFile = d.prepare("INSERT INTO episode_files (episode_id, resolution, watched) VALUES (?, ?, ?)");
    const findEp = d.prepare("SELECT id FROM episodes WHERE series_id = ? AND season_number = ? AND episode_number = ?");

    for (const { r, infoEps, auditEps, audit } of parsed) {
      let sectionId: number | null = null;
      const src = r.server_url && r.server_token ? sourceByAccess.get(`${r.server_url}\n${r.server_token}`) : undefined;
      const secKey = audit?.librarySectionID != null ? String(audit.librarySectionID) : null;
      if (src && secKey) {
        const ck = `${src}:${secKey}`;
        if (!sectionCache.has(ck)) sectionCache.set(ck, Number(mkSection.run(src, secKey, `Section ${secKey}`).lastInsertRowid));
        sectionId = sectionCache.get(ck)!;
      }
      const pref = r.preferred_agent === "tvmaze" || r.preferred_agent === "betaseries" ? r.preferred_agent : null;
      const sid = Number(insSeries.run(sectionId, String(r.rating_key), r.title ?? "(sans titre)", r.original_title ?? null, r.year ?? null,
        r.summary ?? null, r.thumb ?? null, normalizeStatus(r.status), pref, r.streaming_url ?? null,
        r.added_at ?? null, r.last_audit_at ?? null).lastInsertRowid);
      for (const s of ["tvdb", "tmdb", "imdb", "tvmaze", "betaseries", "trakt"]) setExternal(d, sid, s, r[`${s}_id`]);

      // 2. Épisodes du tracker (seasons_info)
      const byTracker = new Map<string, TrackerEpisode[]>();
      for (const e of infoEps) {
        const n = fromRaw(e);
        if (!n) continue;
        const t = rawTracker(e);
        if (!byTracker.has(t)) byTracker.set(t, []);
        byTracker.get(t)!.push(n);
      }
      for (const [t, eps] of byTracker) saveEpisodes(d, sid, t, eps);

      // 3. Épisodes vus seulement par l'audit : créés ; fichiers présents -> episode_files
      const auditOnly: TrackerEpisode[] = [];
      for (const e of auditEps) {
        if (e.number == null) continue;
        if (!findEp.get(sid, e.season, e.number)) {
          auditOnly.push({ season: e.season, number: e.number, title: e.title ?? null, airdate: e.airdate ?? null, airstamp: e.airstamp ?? null });
        }
      }
      if (auditOnly.length) saveEpisodes(d, sid, r.preferred_agent === "betaseries" ? "betaseries" : "tvmaze", auditOnly);
      for (const e of auditEps) {
        if (e.number == null || !e.isDownloaded) continue;
        const ep = findEp.get(sid, e.season, e.number) as any;
        if (ep) insFile.run(ep.id, e.quality != null ? String(e.quality) : null, e.isWatched ? 1 : 0);
      }
    }
    d.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, '1')").run(FLAG);
  });
  run();

  const c = (sql: string) => (d.prepare(sql).get() as any).n as number;
  const after = {
    series: c("SELECT COUNT(*) n FROM series"), episodes: c("SELECT COUNT(*) n FROM episodes"),
    files: c("SELECT COUNT(*) n FROM episode_files"), sources: c("SELECT COUNT(*) n FROM sources"), sections: c("SELECT COUNT(*) n FROM sections"),
  };
  if (rows.length) console.log(`Migration catalogue : séries ${rows.length} -> ${after.series} ; épisodes distincts ${before.size} -> ${after.episodes} ` +
    `(${skipped} sans numéro ignorés) ; fichiers ${after.files} ; sources ${after.sources} ; sections ${after.sections} ; ${Date.now() - t0} ms`);
}
