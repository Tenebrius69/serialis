import { db, getShowById, setShowFields } from "../../data/db";
import { HttpError } from "../../http/http";
import { plexJson } from "../../sources/fetch";
import { ensureSection, defaultAccess, resolveAccess } from "../catalogue/catalog";
import { performShowAudit } from "../audit/audit";
import { lookupNewShow, storeSeasonsInfo } from "../catalogue/metadata";
import { getApiKey, getTracker } from "../../data/db";
import { sectionsSeries, elementsSection, planifierSection } from "../../../core/synchro-plex";
import { forEachBatch, startSync, endSync, stepSync, syncStatus } from "./sync-status";

/** Message d'erreur sans adresse : une erreur réseau cite l'URL, qu'on ne journalise jamais. */
const safeErr = (e: unknown) => (e as any)?.code || (e as any)?.name || "erreur";

interface Access { source_id: number; url: string; token: string }
const accesses = () => db.prepare("SELECT source_id, url, dechiffrer_jeton(token) AS token FROM server_access WHERE source_id IN (SELECT id FROM sources WHERE owned = 1) ORDER BY source_id").all() as Access[];

const sectionsOf = async (a: Access): Promise<any[] | null> => {
  const data = await plexJson(a.url, "/library/sections", a.token);
  return data ? sectionsSeries(data) : null;
};

function setCategories(seriesId: number, genres: any[] | undefined) {
  if (!genres?.length) return;
  const insCat = db.prepare("INSERT OR IGNORE INTO categories (name) VALUES (?)");
  const getCat = db.prepare("SELECT id FROM categories WHERE name = ?");
  const link = db.prepare("INSERT OR IGNORE INTO series_categories (series_id, category_id) VALUES (?, ?)");
  for (const g of genres) {
    if (!g?.tag) continue;
    insCat.run(g.tag);
    link.run(seriesId, (getCat.get(g.tag) as any).id);
  }
}

// ---------- Source et sections ----------
let retries = 0;

/** Nom du serveur (friendlyName), identifiant machine, sections et rattachement des séries. Tolérant à l'échec. */
export async function bootstrapSources(): Promise<void> {
  let failed = false;
  for (const a of accesses()) {
    try {
      const root = await plexJson(a.url, "/", a.token);
      if (!root) { failed = true; continue; }
      const name: string | undefined = root.MediaContainer.friendlyName;
      const machine: string | undefined = root.MediaContainer.machineIdentifier;
      if (machine) db.prepare("UPDATE sources SET machine_id = ? WHERE id = ?").run(machine, a.source_id);
      if (name) {
        try { db.prepare("UPDATE sources SET name = ? WHERE id = ?").run(name, a.source_id); }
        catch { /* nom déjà pris par une autre source : on garde l'actuel */ }
      }
      const secs = await sectionsOf(a);
      if (!secs) { failed = true; continue; }
      const baseline = db.prepare(`UPDATE series SET section_id = COALESCE(section_id, ?), plex_added_at = COALESCE(plex_added_at, ?),
        plex_updated_at = COALESCE(plex_updated_at, ?) WHERE rating_key = ? AND (section_id IS NULL OR section_id = ?)`);
      for (const s of secs) {
        const secId = ensureSection(a.source_id, String(s.key), s.title);
        db.prepare("UPDATE sections SET title = ?, media_type = 'show', last_scanned_at = CURRENT_TIMESTAMP WHERE id = ?").run(s.title, secId);
        const all = await plexJson(a.url, `/library/sections/${encodeURIComponent(s.key)}/all`, a.token);
        if (!all) { failed = true; continue; }
        db.transaction(() => {
          for (const it of all.MediaContainer.Metadata || []) {
            baseline.run(secId, it.addedAt ?? null, it.updatedAt ?? null, String(it.ratingKey), secId);
            const row = db.prepare("SELECT id FROM series WHERE rating_key = ? AND section_id = ?").get(String(it.ratingKey), secId) as any;
            if (!row) continue;
            setCategories(row.id, it.Genre);
            db.prepare(`UPDATE series SET network = COALESCE(network, ?), first_air_date = COALESCE(first_air_date, ?),
              original_title = COALESCE(original_title, ?) WHERE id = ?`).run(it.studio ?? null, it.originallyAvailableAt ?? null, it.originalTitle ?? null, row.id);
          }
        })();
      }
    } catch (e) {
      failed = true;
      console.warn(`Initialisation des sources : échec (${safeErr(e)})`);
    }
  }
  if (failed && retries < 5) {
    retries++;
    setTimeout(() => bootstrapSources().catch(() => {}), 5 * 60 * 1000).unref();
  } else if (!failed) retries = 0;
}

// ---------- Actualisation incrémentale ----------
export interface IncrementalResult { added: number; modified: number; removed: number; failed: number; unchanged: number; available: number }

export async function incrementalSync(serverUrl?: string, addNew = true): Promise<IncrementalResult> {
  let list = accesses();
  if (serverUrl) list = [resolveAccess(serverUrl)];
  if (!list.length) throw new HttpError(400, "Aucun serveur Plex connu");
  const key = "plex-incremental";
  const total: IncrementalResult = { added: 0, modified: 0, removed: 0, failed: 0, unchanged: 0, available: 0 };
  const bsKey = getApiKey("betaseries"), tracker = getTracker("audit");
  startSync(key, 0, "Actualisation Plex");
  try {
    for (const a of list) {
      const run = Number(db.prepare("INSERT INTO sync_runs (source_id, kind, started_at) VALUES (?, 'incremental', ?)").run(a.source_id, new Date().toISOString()).lastInsertRowid);
      const r: IncrementalResult = { added: 0, modified: 0, removed: 0, failed: 0, unchanged: 0, available: 0 };
      try {
        const secs = await sectionsOf(a);
        if (!secs) throw new Error("sections");
        syncStatus[key].total += secs.length;
        const todo: { id: number; isNew: boolean; item: any; secId: number }[] = [];
        for (const s of secs) {
          const secId = ensureSection(a.source_id, String(s.key), s.title);
          // Décision du propriétaire (2026-11-22) : les séries nouvelles de Plex sont ajoutées automatiquement (addNew, vrai par défaut) dans les sections déjà suivies ; celles d'une section jamais suivie sont seulement comptées (available)
          const followed = !!db.prepare("SELECT 1 FROM series WHERE section_id = ? LIMIT 1").get(secId);
          const all = await plexJson(a.url, `/library/sections/${encodeURIComponent(s.key)}/all`, a.token);
          stepSync(key, syncStatus[key].current + 1);
          if (!all) { r.failed++; continue; }
          const items = elementsSection(all);
          const local = db.prepare("SELECT id, rating_key, plex_updated_at, removed_at, section_id, audited_at FROM series WHERE section_id = ? OR section_id IS NULL").all(secId) as any[];
          const plan = planifierSection(items, local, secId, { addNew, suivie: followed });
          r.available += plan.disponibles;
          r.unchanged += plan.inchanges;
          for (const it of plan.nouveaux) {
            const id = Number(db.prepare(`INSERT INTO series (section_id, rating_key, title, original_title, year, summary, thumb, network, first_air_date)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(secId, String(it.ratingKey), it.title, it.originalTitle ?? null, it.year ?? null, it.summary ?? null, it.thumb ?? null,
              it.studio ?? null, it.originallyAvailableAt ?? null).lastInsertRowid);
            setCategories(id, it.Genre);
            todo.push({ id, isNew: true, item: it, secId });
          }
          for (const e of plan.existants) {
            if (e.rattacher) db.prepare("UPDATE series SET section_id = ? WHERE id = ?").run(secId, e.ligne.id);
            if (e.reactiver) db.prepare("UPDATE series SET removed_at = NULL WHERE id = ?").run(e.ligne.id);
            setCategories(e.ligne.id, e.item.Genre);
            // Modifiée dans Plex, ou jamais auditée (ajoutée sans audit) : on la reprend.
            if (e.reprendre) todo.push({ id: e.ligne.id, isNew: false, item: e.item, secId });
          }
          for (const l of plan.retires) {
            db.prepare("UPDATE series SET removed_at = CURRENT_TIMESTAMP WHERE id = ?").run(l.id);
            r.removed++;
          }
          db.prepare("UPDATE sections SET last_scanned_at = CURRENT_TIMESTAMP WHERE id = ?").run(secId);
        }

        syncStatus[key].total += todo.length;
        await forEachBatch(todo, 5, null, async (t) => {
          try {
            const show = getShowById(t.id)!;
            if (t.isNew) {
              const meta = await lookupNewShow(show.title, show.year ?? undefined, getTracker("library"), bsKey);
              setShowFields(t.id, { tvmaze_id: meta.tvmaze_id, betaseries_id: meta.betaseries_id, status: meta.status });
              if (meta.info) storeSeasonsInfo(t.id, meta.betaseries_id && !meta.tvmaze_id ? "betaseries" : "tvmaze", meta.info);
            }
            const res = await performShowAudit(getShowById(t.id)!, a, tracker, bsKey);
            if (!res) { r.failed++; return; }
            db.prepare("UPDATE series SET plex_added_at = ?, plex_updated_at = ? WHERE id = ?").run(t.item.addedAt ?? null, t.item.updatedAt ?? null, t.id);
            t.isNew ? r.added++ : r.modified++;
          } catch (e) {
            r.failed++;
            console.warn(`Recontrôle d'une série échoué (${safeErr(e)})`);
          } finally {
            stepSync(key, syncStatus[key].current + 1);
          }
        });
      } catch (e) {
        r.failed++;
        console.warn(`Actualisation incrémentale échouée (${safeErr(e)})`);
      }
      db.prepare("UPDATE sync_runs SET finished_at = ?, added = ?, modified = ?, removed = ?, failed = ? WHERE id = ?")
        .run(new Date().toISOString(), r.added, r.modified, r.removed, r.failed, run);
      for (const k of Object.keys(total) as (keyof IncrementalResult)[]) total[k] += r[k];
    }
  } finally {
    endSync(key);
  }
  return total;
}

// ---------- Pistes audio et sous-titres ----------
/** Sécurité H1 : jamais de lecture des pistes d'un fichier d'ami par le profil Plex local (ses pistes viennent de la synchro des amis). */
const SANS_AMIS = `AND NOT EXISTS (SELECT 1 FROM sources so WHERE so.id = COALESCE(s.source_id, sec.source_id) AND so.owned = 0)`;
export async function syncStreams(limit?: number, serverUrl?: string) {
  const key = "plex-streams";
  const rows = db.prepare(`
    SELECT f.id fid, f.plex_rating_key rk, COALESCE(sec.source_id, (SELECT MIN(source_id) FROM server_access)) src
    FROM episode_files f JOIN episodes e ON e.id = f.episode_id JOIN series s ON s.id = e.series_id
    LEFT JOIN sections sec ON sec.id = s.section_id
    WHERE f.streams_read_at IS NULL AND f.plex_rating_key IS NOT NULL AND s.removed_at IS NULL ${SANS_AMIS}
    ORDER BY f.id ${limit ? "LIMIT " + Math.floor(limit) : ""}`).all() as any[];
  const acc = new Map<number, Access>(accesses().map((a) => [a.source_id, a]));
  const fallback = serverUrl ? resolveAccess(serverUrl) : defaultAccess();
  const del = db.prepare("DELETE FROM file_streams WHERE file_id = ?");
  const ins = db.prepare(`INSERT INTO file_streams (file_id, stream_type, language_code, codec, channels, title, is_default, is_forced, is_sdh, is_external)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const out = { processed: 0, audio: 0, subtitle: 0, failed: 0, remaining: 0 };
  startSync(key, rows.length, "Pistes audio et sous-titres");
  try {
    await forEachBatch(rows, 5, key, async (r) => {
      const a = acc.get(r.src) ?? fallback;
      if (!a) { out.failed++; return; }
      try {
        const data = await plexJson(a.url, `/library/metadata/${encodeURIComponent(r.rk)}`, a.token);
        const streams: any[] = data?.MediaContainer?.Metadata?.[0]?.Media?.[0]?.Part?.[0]?.Stream;
        if (!data) { out.failed++; return; }
        db.transaction(() => {
          del.run(r.fid);
          for (const s of streams || []) {
            const type = s.streamType === 2 ? "audio" : s.streamType === 3 ? "subtitle" : null;
            if (!type) continue;
            ins.run(r.fid, type, s.languageCode ?? null, s.codec ?? null, type === "audio" ? s.channels ?? null : null,
              s.displayTitle ?? s.title ?? null, s.default ? 1 : 0, s.forced ? 1 : 0, s.hearingImpaired ? 1 : 0, s.key ? 1 : 0);
            out[type]++;
          }
          db.prepare("UPDATE episode_files SET streams_read_at = CURRENT_TIMESTAMP WHERE id = ?").run(r.fid);
        })();
        out.processed++;
      } catch (e) {
        out.failed++;
        console.warn(`Lecture des pistes échouée (${safeErr(e)})`);
      }
    });
  } finally {
    endSync(key);
  }
  out.remaining = (db.prepare(`SELECT COUNT(*) n FROM episode_files f JOIN episodes e ON e.id = f.episode_id JOIN series s ON s.id = e.series_id
    LEFT JOIN sections sec ON sec.id = s.section_id
    WHERE f.streams_read_at IS NULL AND f.plex_rating_key IS NOT NULL AND s.removed_at IS NULL ${SANS_AMIS}`).get() as any).n;
  return out;
}
