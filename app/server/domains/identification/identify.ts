import { db, getShowById, setShowFields, queryShows, Show } from "../../data/db";
import { thumbUrl } from "../plex/plex";
import { defaultAccess, plexOnlySeasons } from "../catalogue/catalog";
import { enrichFromPlex } from "../audit/audit";
import { accesPlexSerie, sourcePossedee } from "../plex/raccord-amis";
import { storeSeasonsInfo, storeAnilistLink, refreshFromAnilist } from "../catalogue/metadata";
import * as tvmaze from "../../sources/tvmaze";
import * as betaseries from "../../sources/betaseries";
import * as anilist from "../../sources/anilist";
import { saveEpisodes } from "../../data/catalog-core";
import { stockage } from "../../data/stockage-sqlite";
import { lignesIdentification, construireIdentification, signature, type IdentKind, type IdentItem } from "../../../core/identification";
import { entriesAround, entriesFor, mainEntry, type AnimeEntry } from "../../sources/animemap";
import { HttpError, logError } from "../../http/http";
import { forEachBatch, startSync, endSync, syncStatus } from "../plex/sync-status";

export type { IdentKind, IdentItem };

/** Série que Plex range en animation : section ou genre. */
const ANIM_SQL = (a: string) => `(EXISTS (SELECT 1 FROM sections z WHERE z.id = ${a}.section_id AND lower(z.title) LIKE '%anim%')
  OR EXISTS (SELECT 1 FROM series_categories sc JOIN categories c ON c.id = sc.category_id WHERE sc.series_id = ${a}.id AND lower(c.name) IN ('anime', 'animation', 'animé')))`;

/** Lignes agrégées (liaison, identifiants, saisons de Plex hors site, année du premier épisode suivi, fichiers) : calcul dans core/identification.ts. */
type Counts = Record<IdentKind, number>;
const lignesIdent = async () => lignesIdentification(await stockage.donneesIdentification());

const pluriel = (n: number, un: string, plus: string) => (n > 1 ? plus : un);


export async function buildIdentification(): Promise<{ counts: Counts; items: IdentItem[]; confirmedItems: IdentItem[]; pendingTypes: number }> {
  return construireIdentification(await lignesIdent(), (r) => thumbUrl({ id: r.id, thumb: r.thumb }));
}

export interface RelinkResult { tried: number; linked: number; viaAnilist: number; conflicts: number; failed: number; notFound: number; remaining: number }
type Outcome = "linked" | "viaAnilist" | "conflict" | "notFound" | "failed" | "skipped";

/** Série de la base portant déjà cet identifiant AniList principal (autre que `except`). */
const ownerOfAnilist = (anilistId: number, except: number) =>
  db.prepare("SELECT series_id FROM external_ids WHERE service = 'anilist' AND value = ? AND series_id <> ? LIMIT 1").get(String(anilistId), except);

/** Série rangée en animation (règle ANIM_SQL). */
const isAnimation = (id: number) => !!(db.prepare(`SELECT ${ANIM_SQL("s")} AS a FROM series s WHERE s.id = ?`).get(id) as any)?.a;

/** Dernier recours des animations : correspondance TVDB / TMDB / IMDb → AniList. Si AniList ne répond pas (erreur propagée), rien n'est lié. */
export async function relinkViaAnilist(show: Show): Promise<Outcome> {
  const entries = await entriesFor(show);
  if (!entries.length) return "notFound";
  if (ownerOfAnilist(mainEntry(entries).id, show.id)) return "conflict";
  await refreshFromAnilist(show, entries);
  storeAnilistLink(show.id, entries, true);
  return "viaAnilist";
}

/** Série de la base portant déjà cet identifiant TVMaze (autre que `except`). */
const ownerOfTvmaze = (tvmazeId: number, except: number) =>
  db.prepare("SELECT series_id FROM external_ids WHERE service = 'tvmaze' AND value = ? AND series_id <> ? LIMIT 1").get(String(tvmazeId), except);

async function relinkOne(id: number): Promise<Outcome> {
  const show: Show | undefined = getShowById(id);
  if (!show || show.removed_at || show.tvmaze_id || show.betaseries_id || show.anilist_id) return "skipped";
  try {
    // Série d'un serveur partagé : jamais de lecture avec le profil local (adresse et jeton de l'ami) ; la liaison se fait sur les seules données déjà stockées.
    const acc = !sourcePossedee(show.source_id) ? null : (accesPlexSerie(show) ?? defaultAccess());
    if (acc) await enrichFromPlex(show, acc.url, acc.token).catch((e) => logError("Identification : lecture Plex impossible", e));
    const found = await tvmaze.resolveShow(show as any);
    if (!found) return isAnimation(show.id) ? await relinkViaAnilist(show) : "notFound";
    if (ownerOfTvmaze(found.id, show.id)) return "conflict";
    setShowFields(show.id, { tvmaze_id: found.id, status: tvmaze.mapStatus(found.data?.status ?? "Unknown"), kind: found.data?.type ?? null });
    const info = await tvmaze.fetchSeasonsInfo(found.id).catch(() => null);
    if (info) storeSeasonsInfo(show.id, "tvmaze", info);
    return "linked";
  } catch (e) {
    logError("Identification d'une série échouée", e);
    return "failed";
  }
}

const unlinkedIds = () => (db.prepare(`SELECT s.id FROM series s WHERE s.removed_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM external_ids x WHERE x.series_id = s.id AND x.service IN ('tvmaze','betaseries','anilist')) ORDER BY s.id`).all() as { id: number }[]).map((r) => r.id);

export const identifyRunning = () => !!syncStatus["identify"]?.active;

/** Relie les séries non reliées (ou la liste donnée, filtrée sur les non reliées) ; jamais d'écrasement d'une liaison existante. */
export async function relinkSeries(ids?: number[]): Promise<RelinkResult> {
  const wanted = new Set(unlinkedIds());
  const list = ids ? ids.filter((i) => wanted.has(i)) : [...wanted];
  const res: RelinkResult = { tried: list.length, linked: 0, viaAnilist: 0, conflicts: 0, failed: 0, notFound: 0, remaining: 0 };
  startSync("identify", list.length, "Identification des séries");
  try {
    await forEachBatch(list, 5, "identify", async (id) => {
      const o = await relinkOne(id);
      if (o === "linked") res.linked++;
      else if (o === "viaAnilist") res.viaAnilist++;
      else if (o === "conflict") res.conflicts++;
      else if (o === "failed") res.failed++;
      else if (o === "notFound") res.notFound++;
    });
  } finally {
    endSync("identify");
  }
  res.remaining = unlinkedIds().length;
  return res;
}

export interface TypesResult { checked: number; notAnimation: number; failed: number; remaining: number }
const pendingTypeIds = () => db.prepare(`SELECT s.id, x.value AS tvmaze_id FROM series s JOIN external_ids x ON x.series_id = s.id AND x.service = 'tvmaze'
  WHERE s.removed_at IS NULL AND s.kind IS NULL AND ${ANIM_SQL("s")} ORDER BY s.id`).all() as { id: number; tvmaze_id: string }[];
export const typesRunning = () => !!syncStatus["types"]?.active;

/** Lit sur TVMaze le type (animation, série jouée…) des séries rangées en animation dans Plex ; ne change aucune liaison. */
export async function checkTypes(): Promise<TypesResult> {
  const list = pendingTypeIds();
  const res: TypesResult = { checked: 0, notAnimation: 0, failed: 0, remaining: 0 };
  startSync("types", list.length, "Contrôle des animés");
  try {
    await forEachBatch(list, 5, "types", async (x) => {
      try {
        const d = await tvmaze.fetchShow(Number(x.tvmaze_id));
        if (!d?.type) { res.failed++; return; }
        setShowFields(x.id, { kind: String(d.type).slice(0, 40) });
        res.checked++;
        if (d.type !== "Animation") res.notAnimation++;
      } catch (e) {
        logError("Contrôle du type d'une série échoué", e);
        res.failed++;
      }
    });
  } finally {
    endSync("types");
  }
  res.remaining = pendingTypeIds().length;
  return res;
}

export interface LinkResult { success: true; name: string; year: string | null; network: string | null; episodes: number; present: number; missing: number; alsoLinked: string | null }
const SITE_MUET = "Le site de dates n'a pas répondu : rien n'a été changé, réessayez.";

/**
 * Applique une liaison choisie à la main : lit d'abord la série sur le site (rien n'est changé en cas d'échec),
 * puis remplace les épisodes attendus. Les fichiers déjà connus de Plex sont gardés et rattachés par saison et numéro.
 */
export async function applyLink(show: Show, service: "tvmaze" | "betaseries" | "anilist", extId: number, bsKey: string | null): Promise<LinkResult> {
  let name = show.title, year: string | null = null, network: string | null = null, info: any = null;
  let aniEntries: AnimeEntry[] = [], aniEps: anilist.AnilistResult | null = null;
  const fields: Record<string, unknown> = {};
  if (service === "tvmaze") {
    const [d, i] = await Promise.all([tvmaze.fetchShow(extId).catch(() => null), tvmaze.fetchSeasonsInfo(extId)]);
    if (!d?.id || !i) throw new HttpError(502, SITE_MUET);
    name = d.name; year = d.premiered ? String(d.premiered).slice(0, 4) : null; network = d.network?.name ?? d.webChannel?.name ?? null; info = i;
    Object.assign(fields, { tvmaze_id: d.id, status: tvmaze.mapStatus(d.status), kind: d.type ?? null });
    if (show.preferred_agent === "betaseries" || show.preferred_agent === "anilist") fields.preferred_agent = null;
  } else if (service === "anilist") {
    aniEntries = await entriesAround(extId); // toutes les saisons de la série
    aniEps = await anilist.fetchAnilistEpisodes(aniEntries);
    name = aniEps.name; year = aniEps.year ? String(aniEps.year) : null; network = "AniList";
    Object.assign(fields, { status: aniEps.status, preferred_agent: "anilist" });
  } else {
    if (!bsKey) throw new HttpError(400, "Aucune clé BetaSeries enregistrée (page Référentiels).");
    info = await betaseries.fetchSeasonsInfo(extId, bsKey).catch(() => null);
    if (!info) throw new HttpError(502, SITE_MUET);
    Object.assign(fields, { betaseries_id: extId, preferred_agent: "betaseries" });
  }
  const other = db.prepare("SELECT s.title FROM external_ids x JOIN series s ON s.id = x.series_id WHERE x.service = ? AND x.value = ? AND x.series_id <> ? AND s.removed_at IS NULL LIMIT 1").get(service, String(extId), show.id) as any;
  db.transaction(() => {
    // Épisodes de l'ancienne liaison : sans fichier, ils disparaissent ; avec fichier, ils restent (hors site tant que le nouveau site ne les connaît pas).
    db.prepare("DELETE FROM episodes WHERE series_id = ? AND tracker IS NOT NULL AND NOT EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = episodes.id)").run(show.id);
    db.prepare("UPDATE episodes SET tracker = NULL, tracker_episode_id = NULL WHERE series_id = ? AND tracker IS NOT NULL").run(show.id);
    db.prepare("DELETE FROM seasons WHERE series_id = ?").run(show.id);
    setShowFields(show.id, fields);
    if (service === "anilist") {
      storeAnilistLink(show.id, aniEntries, false);
      saveEpisodes(db, show.id, "anilist", aniEps!.episodes, { prune: true });
      db.prepare("UPDATE series SET tracker_synced_at = CURRENT_TIMESTAMP WHERE id = ?").run(show.id);
    } else storeSeasonsInfo(show.id, service, info);
  })();
  const n = db.prepare(`SELECT COUNT(*) AS episodes, SUM(EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = e.id)) AS present,
    SUM(e.air_at_utc IS NOT NULL AND datetime(e.air_at_utc) <= datetime('now') AND NOT EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = e.id)) AS missing
    FROM episodes e WHERE e.series_id = ? AND e.tracker IS NOT NULL`).get(show.id) as any;
  return { success: true, name, year, network, episodes: n.episodes ?? 0, present: n.present ?? 0, missing: n.missing ?? 0, alsoLinked: other?.title ?? null };
}

/** « C'est la bonne série » : retire la série de la liste tant que la liaison et les raisons restent les mêmes (`on` faux = annuler). */
export async function confirmLink(id: number, on: boolean) {
  if (!on) { db.prepare("DELETE FROM link_confirmations WHERE series_id = ?").run(id); return { success: true }; }
  for (const r of await lignesIdent()) {
    if (r.id !== id) continue;
    const all = await buildIdentification();
    const it = [...all.items, ...all.confirmedItems].find((x) => x.id === id);
    if (!it) throw new HttpError(409, "Cette série n'est plus à vérifier.");
    if (it.kinds.includes("unlinked")) throw new HttpError(400, "Série non reliée : choisissez d'abord une série du site.");
    db.prepare("INSERT INTO link_confirmations (series_id, signature) VALUES (?, ?) ON CONFLICT(series_id) DO UPDATE SET signature = EXCLUDED.signature, confirmed_at = CURRENT_TIMESTAMP")
      .run(id, signature(r, it.kinds, it.plexOnlySeasons));
    return { success: true };
  }
  throw new HttpError(404, "Série introuvable");
}

export interface IdentDetail {
  id: number; title: string; year: number | null; section_title: string | null; categories: string[];
  plex: { seasons: { season: number; files: number; onSite: boolean }[]; files: number };
  site: { service: "tvmaze" | "betaseries" | "anilist"; ext_id: string; name: string | null; year: string | null; network: string | null; type: string | null; language: string | null; status: string | null; image: string | null; url: string | null;
    episodes: number; present: number; missing: number; seasons: { season: number; total: number; present: number }[] } | null;
  numbering?: string | null; numberingHint?: boolean;
}
/** Comparaison Plex / site d'une série (un appel public à TVMaze pour le nom, la chaîne et le type ; s'il échoue, ces champs sont nuls). */
export async function identDetail(id: number): Promise<IdentDetail> {
  const show = getShowById(id) as any;
  if (!show) throw new HttpError(404, "Série introuvable");
  const seasons = db.prepare(`SELECT e.season_number AS season, COUNT(f.id) AS files, MAX(e.tracker IS NOT NULL) AS onSite
    FROM episodes e JOIN episode_files f ON f.episode_id = e.id WHERE e.series_id = ? GROUP BY e.season_number ORDER BY e.season_number`).all(id) as any[];
  const plex = { seasons: seasons.map((x) => ({ season: x.season, files: x.files, onSite: !!x.onSite })), files: seasons.reduce((n, x) => n + x.files, 0) };
  const service = show.preferred_agent === "anilist" && show.anilist_id ? "anilist" : show.preferred_agent === "betaseries" && show.betaseries_id ? "betaseries"
    : show.tvmaze_id ? "tvmaze" : show.betaseries_id ? "betaseries" : show.anilist_id ? "anilist" : null;
  let site: IdentDetail["site"] = null;
  if (service) {
    const ext = String(service === "tvmaze" ? show.tvmaze_id : service === "anilist" ? show.anilist_id : show.betaseries_id);
    const d = service === "tvmaze" ? await tvmaze.fetchShow(Number(ext)).catch(() => null) : null;
    const a = service === "anilist" ? (await anilist.fetchMedia([Number(ext)]).catch(() => null))?.get(Number(ext)) ?? null : null;
    const rows = db.prepare(`SELECT e.season_number AS season, COUNT(*) AS total, SUM(EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = e.id)) AS present,
      SUM(e.air_at_utc IS NOT NULL AND datetime(e.air_at_utc) <= datetime('now') AND NOT EXISTS (SELECT 1 FROM episode_files f WHERE f.episode_id = e.id)) AS missing
      FROM episodes e WHERE e.series_id = ? AND e.tracker IS NOT NULL GROUP BY e.season_number ORDER BY e.season_number`).all(id) as any[];
    const sum = (k: string) => rows.reduce((n, x) => n + (x[k] ?? 0), 0);
    site = {
      service, ext_id: ext, name: d?.name ?? a?.title?.english ?? a?.title?.romaji ?? null,
      year: d?.premiered ? String(d.premiered).slice(0, 4) : a ? String(a.seasonYear ?? a.startDate?.year ?? "") || null : null, network: d?.network?.name ?? d?.webChannel?.name ?? (a ? "AniList" : null),
      type: d?.type ?? a?.format ?? show.kind ?? null, language: d?.language ?? (a ? "ja" : null), status: d?.status ?? a?.status ?? null, image: d?.image?.medium ?? a?.coverImage?.medium ?? null,
      url: service === "tvmaze" ? `https://www.tvmaze.com/shows/${Number(ext)}` : service === "anilist" ? `https://anilist.co/anime/${Number(ext)}` : null,
      episodes: sum("total"), present: sum("present"), missing: sum("missing"), seasons: rows.map((x) => ({ season: x.season, total: x.total, present: x.present ?? 0 })),
    };
  }
  const cats = db.prepare("SELECT c.name FROM series_categories sc JOIN categories c ON c.id = sc.category_id WHERE sc.series_id = ? ORDER BY c.name").all(id) as any[];
  return { id, title: show.title, year: show.year ?? null, section_title: show.section_title ?? null, categories: cats.map((x) => x.name), plex, site,
    numbering: show.numbering ?? null, numberingHint: !!site && plexOnlySeasons(id).length > 0 };
}
