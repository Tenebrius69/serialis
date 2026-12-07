// Lectures de l'appli autonome : mêmes formes de réponse que les routes du serveur PC (library, agenda, audit),
// calculées depuis IndexedDB. Lectures seules, aucun réseau. Équivalents : server/data/db.ts (SHOW_SQL),
// http/routes/agenda.ts, domains/catalogue/catalog.ts (buildAudits).

import { cheminAfficheValide, PREFIXE_AFFICHE } from "./affiches";
import { assemblerAudits, type LigneAudit, type LigneFlux } from "../../core/audits";
import { legacyStatus } from "../../core/statuts";
import type { Show, AgendaItem, AuditShow, SyncRun } from "../shared/api/types";

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const fin = (tx: IDBTransaction) => new Promise<void>((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });

/** Lit des magasins entiers en une transaction (lecture seule). */
export async function lireMagasins(db: IDBDatabase, noms: string[]): Promise<Record<string, any[]>> {
  const tx = db.transaction(noms, "readonly"), f = fin(tx);
  const r: Record<string, any[]> = {};
  for (const n of noms) r[n] = await req(tx.objectStore(n).getAll());
  await f;
  return r;
}

const CLES_INTERDITES = new Set(["__proto__", "constructor", "prototype"]);

/** Adresse complète : telle quelle. Chemin Plex (jeton exigé) : « plex-affiche:/chemin », lu avec l'en-tête X-Plex-Token puis servi en blob: URL (affiches.ts). */
const affiche = (t: string | null | undefined) => (t && /^https?:/i.test(t) ? t : t && cheminAfficheValide(t) ? PREFIXE_AFFICHE + t : null);

/** Fiches séries (Bibliothèque), triées comme le serveur : ajout récent d'abord. */
export async function listeSeries(db: IDBDatabase, maintenant = new Date()): Promise<Show[]> {
  const m = await lireMagasins(db, ["series", "external_ids", "sections", "sources", "categories", "series_categories", "episodes", "episode_files"]);
  const ids = new Map<number, Record<string, any>>();
  for (const e of m.external_ids) { if (!ids.has(e.series_id)) ids.set(e.series_id, Object.create(null)); if (!CLES_INTERDITES.has(e.service)) ids.get(e.series_id)![e.service] = e.value; }
  const sections = new Map<number, any>(m.sections.map((s) => [s.id, s]));
  const sources = new Map<number, any>(m.sources.map((s) => [s.id, s]));
  const noms = new Map<number, string>(m.categories.map((c) => [c.id, c.name]));
  const cats = new Map<number, string[]>();
  for (const l of m.series_categories) { const n = noms.get(l.category_id); if (n) cats.set(l.series_id, [...(cats.get(l.series_id) ?? []), n]); }
  const avecFichier = new Set<number>(m.episode_files.map((f) => f.episode_id));
  const jour = maintenant.toISOString().slice(0, 10);
  const manquants = new Map<number, number>();
  for (const e of m.episodes) if (e.air_date != null && e.air_date <= jour && !avecFichier.has(e.id)) manquants.set(e.series_id, (manquants.get(e.series_id) ?? 0) + 1);
  const num = (v: unknown) => (v == null ? null : Number(v));
  return m.series
    .sort((a, b) => { const x = String(a.added_at ?? ""), y = String(b.added_at ?? ""); return x < y ? 1 : x > y ? -1 : b.id - a.id; })
    .map((s) => {
      const x = ids.get(s.id) ?? {}, sec = s.section_id != null ? sections.get(s.section_id) : null;
      return {
        id: s.id, rating_key: String(s.rating_key), title: s.title, year: s.year ?? null, thumb: affiche(s.thumb), summary: s.summary ?? null,
        tvmaze_id: num(x.tvmaze), betaseries_id: num(x.betaseries), anilist_id: num(x.anilist), tmdb_id: num(x.tmdb), tvdb_id: num(x.tvdb),
        status: legacyStatus(s.status), preferred_agent: s.preferred_tracker ?? null, numbering: s.numbering ?? null, streaming_url: s.streaming_url ?? null,
        added_at: s.added_at, last_audit_at: s.audited_at ?? null, favorite: s.favorite ?? 0, missing_count: manquants.get(s.id) ?? 0,
        source_name: sec ? sources.get(sec.source_id)?.name ?? null : null, section_title: sec?.title ?? null,
        categories: (cats.get(s.id) ?? []).sort(), removed_at: s.removed_at ?? null,
      } as Show;
    });
}

/** Planning : épisodes datés de -90 à +365 jours, plus les épisodes sans date des séries en cours (même règle que le serveur). */
export async function lireAgenda(db: IDBDatabase, maintenant = new Date()): Promise<AgendaItem[]> {
  const m = await lireMagasins(db, ["episodes", "series", "episode_files", "external_ids"]);
  const jour = (d: Date) => d.toISOString().slice(0, 10);
  const debut = new Date(maintenant); debut.setDate(maintenant.getDate() - 90);
  const fini = new Date(maintenant); fini.setDate(maintenant.getDate() + 365);
  const [d0, d1, annee] = [jour(debut), jour(fini), String(maintenant.getFullYear())];
  const series = new Map<number, any>(m.series.map((s) => [s.id, s]));
  const fichiers = new Map<number, any[]>();
  for (const f of m.episode_files) fichiers.set(f.episode_id, [...(fichiers.get(f.episode_id) ?? []), f]);
  const ext = new Map<number, Record<string, string>>();
  for (const e of m.external_ids) { if (!ext.has(e.series_id)) ext.set(e.series_id, Object.create(null)); if (!CLES_INTERDITES.has(e.service)) ext.get(e.series_id)![e.service] = e.value; }
  const suivis = m.episodes.filter((e) => e.tracker != null);
  const anneeSuivie = new Set<number>(suivis.filter((e) => String(e.air_at_utc ?? e.air_date ?? "").slice(0, 4) === annee).map((e) => e.series_id));
  const num = (v: unknown) => (v == null ? null : Number(v));
  const liste = suivis.filter((e) => {
    const s = series.get(e.series_id);
    if (!s || s.removed_at) return false;
    if (e.air_date != null) return e.air_date >= d0 && e.air_date <= d1;
    return e.air_at_utc == null && s.status === "continuing" && anneeSuivie.has(s.id);
  }).map((e) => {
    const s = series.get(e.series_id), f = fichiers.get(e.id) ?? [], x = ext.get(s.id) ?? {};
    return {
      id: e.tracker_episode_id, ratingKey: String(s.rating_key), showId: num(x.tvmaze), betaseriesId: num(x.betaseries), anilistId: num(x.anilist),
      showTitle: s.title, episodeTitle: e.title, season: e.season_number, number: e.episode_number,
      airdate: e.air_date, airstamp: e.air_at_utc ?? (e.air_date ? `${e.air_date}T12:00:00Z` : null),
      summary: e.summary, thumb: affiche(s.thumb), isPrevisional: !e.air_date && !e.air_at_utc,
      isDownloaded: f.length > 0, isWatched: f.some((y) => y.watched === 1), quality: f.find((y) => y.resolution != null)?.resolution ?? undefined,
    } as AgendaItem;
  });
  const t = (a: any) => new Date(a.airstamp || a.airdate).getTime();
  return liste.sort((a, b) => t(a) - t(b));
}

/** Audit des séries données (ou de toutes les séries actives), lu en base sans réseau. */
export async function lireAudits(db: IDBDatabase, serieId?: number, maintenant = Date.now()): Promise<AuditShow[]> {
  const m = await lireMagasins(db, ["series", "sections", "episodes", "episode_files", "file_streams"]);
  const sections = new Map<number, any>(m.sections.map((s) => [s.id, s]));
  const series = m.series.filter((s) => (serieId != null ? s.id === serieId : !s.removed_at && s.audited_at)).sort((a, b) => a.id - b.id)
    .map((s) => ({ ...s, section_key: s.section_id != null ? sections.get(s.section_id)?.plex_key ?? null : null, status: legacyStatus(s.status) }));
  const ids = new Set<number>(series.map((s) => s.id));
  const premier = new Map<number, any>();
  for (const f of m.episode_files.sort((a, b) => a.id - b.id)) if (!premier.has(f.episode_id)) premier.set(f.episode_id, f);
  const lignes: LigneAudit[] = m.episodes.filter((e) => e.tracker != null && ids.has(e.series_id))
    .sort((a, b) => a.series_id - b.series_id || a.season_number - b.season_number || a.episode_number - b.episode_number)
    .map((e) => {
      const f = premier.get(e.id);
      return {
        series_id: e.series_id, s: e.season_number, n: e.episode_number, title: e.title ?? null, air_date: e.air_date ?? null, air_at_utc: e.air_at_utc ?? null,
        resolution: f?.resolution ?? null, watched: f?.watched ?? null, container: f?.container ?? null, video_codec: f?.video_codec ?? null, hdr: f?.hdr ?? null,
        audio_codec: f?.audio_codec ?? null, audio_channels: f?.audio_channels ?? null, fid: f?.id ?? null, streams_read_at: f?.streams_read_at ?? null,
      };
    });
  const flux = m.file_streams as LigneFlux[];
  return assemblerAudits(series, lignes, flux, () => null, maintenant) as AuditShow[];
}

/** Journal des synchronisations (table sync_runs), du plus récent au plus ancien. */
export async function lireJournal(db: IDBDatabase): Promise<SyncRun[]> {
  const m = await lireMagasins(db, ["sync_runs", "sources"]);
  const sources = new Map<number, string>(m.sources.map((s) => [s.id, s.name]));
  return m.sync_runs.sort((a, b) => b.id - a.id).slice(0, 30).map((r) => ({
    id: r.id, source_name: r.source_id != null ? sources.get(r.source_id) ?? null : null, kind: r.kind, started_at: r.started_at, finished_at: r.finished_at ?? null,
    added: r.added ?? 0, modified: r.modified ?? 0, removed: r.removed ?? 0, failed: r.failed ?? 0,
  }));
}
