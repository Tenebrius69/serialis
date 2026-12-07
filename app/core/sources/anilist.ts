// AniList (GraphQL public, lecture sans clé) : requêtes, analyse des réponses, épisodes. Le transport est injecté (`Gql`) :
// serveur PC = node-fetch, PWA = fetch du navigateur (file d'attente et limite de débit dans le transport, pas ici).

import { ErreurSource } from "./erreur";
import { mainEntry, type AnimeEntry } from "./animemap";
import type { TrackerEpisode } from "../episodes";

export const API_ANILIST = "https://graphql.anilist.co";
/** Un appel GraphQL : renvoie `data` ou lève une `ErreurSource` (502). */
export type Gql = <T = any>(query: string, variables: Record<string, unknown>) => Promise<T>;

const BATCH = 50;
const SCHEDULE_PAGES = 4; // au plus 200 épisodes datés par série
const DAY = 86400000;

const MEDIA_FIELDS = `id title { romaji english } format episodes status seasonYear
  startDate { year month day } endDate { year month day } coverImage { medium }
  airingSchedule(page: 1, perPage: 50) { pageInfo { hasNextPage } nodes { episode airingAt } }`;
export const Q_BATCH = `query ($ids: [Int], $n: Int) { Page(page: 1, perPage: $n) { media(id_in: $ids, type: ANIME) { ${MEDIA_FIELDS} } } }`;
export const Q_SCHEDULE = `query ($id: Int, $p: Int) { Media(id: $id, type: ANIME) { airingSchedule(page: $p, perPage: 50) { pageInfo { hasNextPage } nodes { episode airingAt } } } }`;
export const Q_SEARCH = `query ($q: String) { Page(page: 1, perPage: 10) { media(search: $q, type: ANIME, sort: SEARCH_MATCH) {
  id title { romaji english } format episodes status seasonYear startDate { year } coverImage { medium } } } }`;
export const Q_TRAILER = `query ($id: Int) { Media(id: $id, type: ANIME) { trailer { id site } } }`;

export interface AnilistMedia {
  id: number; title: { romaji?: string | null; english?: string | null }; format: string | null; episodes: number | null; status: string | null;
  seasonYear: number | null; startDate: { year?: number | null; month?: number | null; day?: number | null } | null; endDate: { year?: number | null; month?: number | null; day?: number | null } | null;
  coverImage?: { medium?: string | null } | null; airingSchedule?: { pageInfo?: { hasNextPage?: boolean }; nodes: { episode: number; airingAt: number }[] } | null;
}
export const nameOf = (m: AnilistMedia) => m.title?.english || m.title?.romaji || `AniList ${m.id}`;

/** Corps d'une réponse GraphQL → `data`, ou ErreurSource 502 (erreurs signalées ou données absentes). */
export function donneesGql<T = any>(body: any): T {
  if (body?.errors?.length || !body?.data) throw new ErreurSource(502, "AniList n'a pas répondu");
  return body.data as T;
}

/** Date en ms d'une date partielle AniList : année et mois requis, jour 1 par défaut ; sinon null (rien n'est inventé). */
function ymd(d: AnilistMedia["startDate"]): number | null {
  if (!d?.year || !d.month) return null;
  const t = Date.UTC(d.year, d.month - 1, d.day || 1);
  return Number.isFinite(t) ? t : null;
}
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Une fiche par identifiant (lots de 50). Les identifiants inconnus d'AniList sont absents du résultat. */
export async function fetchMedia(gql: Gql, ids: number[]): Promise<Map<number, AnilistMedia>> {
  const out = new Map<number, AnilistMedia>();
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH);
    const d = await gql<{ Page: { media: AnilistMedia[] } }>(Q_BATCH, { ids: part, n: part.length });
    for (const m of d.Page.media || []) {
      let nodes = m.airingSchedule?.nodes ?? [];
      let more = !!m.airingSchedule?.pageInfo?.hasNextPage;
      for (let p = 2; more && p <= SCHEDULE_PAGES; p++) {
        const s = (await gql<any>(Q_SCHEDULE, { id: m.id, p })).Media?.airingSchedule;
        nodes = nodes.concat(s?.nodes ?? []);
        more = !!s?.pageInfo?.hasNextPage;
      }
      m.airingSchedule = { nodes };
      out.set(m.id, m);
    }
  }
  return out;
}

/** Épisodes d'une fiche : date du calendrier AniList si connue, sinon ESTIMÉE (début + 7 jours par épisode, bornée par la fin si la série est terminée). */
export function episodesOf(m: AnilistMedia, entry: AnimeEntry, taken: Map<number, number>): TrackerEpisode[] {
  const sched = new Map<number, number>();
  for (const n of m.airingSchedule?.nodes ?? []) if (n.episode > 0 && n.airingAt) sched.set(n.episode, n.airingAt * 1000);
  const total = m.episodes && m.episodes > 0 ? m.episodes : Math.max(0, ...sched.keys());
  const start = ymd(m.startDate), end = m.status === "FINISHED" ? ymd(m.endDate) : null;
  // Plusieurs fiches sans décalage dans la saison 0 (OVA, spéciaux) : on les met à la suite.
  const offset = entry.offset ?? (entry.season === 0 ? taken.get(0) ?? 0 : 0);
  const out: TrackerEpisode[] = [];
  for (let k = 1; k <= total; k++) {
    let t: number | null = sched.get(k) ?? null;
    if (t == null && start != null) {
      t = start + (k - 1) * 7 * DAY;
      if (end != null) t = Math.min(Math.max(t, start), end);
    }
    const number = k + offset;
    out.push({
      season: entry.season, number, title: null, type: "regular", trackerId: `${m.id}:${k}`,
      airdate: t != null ? day(t) : null,
      airstamp: t != null ? (sched.has(k) ? new Date(t).toISOString() : `${day(t)}T12:00:00Z`) : null,
    });
  }
  return out;
}

export interface AnilistResult { episodes: TrackerEpisode[]; status: string; name: string; year: number | null; image: string | null }

/** Statut commun (libellé TVMaze) à partir des fiches : en cours > à venir > terminée > annulée. */
export function statusOf(list: AnilistMedia[]): string {
  const s = list.map((m) => m.status);
  if (s.includes("RELEASING")) return "Continuing";
  if (s.includes("NOT_YET_RELEASED")) return "To Be Determined";
  if (s.includes("FINISHED")) return "Ended";
  if (s.includes("CANCELLED")) return "Canceled";
  return "Unknown";
}

/** Assemble les fiches déjà lues : épisodes numérotés pour coller à Plex (saison de la correspondance, numéro = k + décalage), sans doublon. Pur. */
export function assemblerEpisodes(entries: AnimeEntry[], media: Map<number, AnilistMedia>): AnilistResult {
  const found = entries.filter((e) => media.has(e.id));
  if (!found.length) throw new ErreurSource(502, "AniList ne connaît pas cette série");
  const seen = new Set<string>(), episodes: TrackerEpisode[] = [];
  const maxBySeason = new Map<number, number>();
  for (const e of found) {
    for (const ep of episodesOf(media.get(e.id)!, e, new Map([[0, maxBySeason.get(0) ?? 0]]))) {
      const key = `${ep.season}-${ep.number}`;
      if (seen.has(key)) continue;
      seen.add(key);
      episodes.push(ep);
      maxBySeason.set(ep.season, Math.max(maxBySeason.get(ep.season) ?? 0, ep.number));
    }
  }
  const first = media.get(mainEntry(found).id)!;
  return { episodes, status: statusOf(found.map((e) => media.get(e.id)!)), name: nameOf(first), year: first.seasonYear ?? first.startDate?.year ?? null, image: first.coverImage?.medium ?? null };
}

/** Lève ErreurSource 404 sans fiche, 502 si AniList ne répond pas ou ne connaît aucune fiche : l'appelant ne change alors rien. */
export async function fetchAnilistEpisodes(gql: Gql, entries: AnimeEntry[]): Promise<AnilistResult> {
  if (!entries.length) throw new ErreurSource(404, "Aucune fiche AniList");
  return assemblerEpisodes(entries, await fetchMedia(gql, [...new Set(entries.map((e) => e.id))]));
}

export interface AnilistHit { id: number; name: string; year?: number; thumb?: string; type: string | null; status: string | null; episodes: number | null; language: string }
/** Fiches de la recherche manuelle (réponse brute de `Q_SEARCH`). */
export function resultatsRecherche(medias: AnilistMedia[] | null | undefined): AnilistHit[] {
  return (medias || []).map((m) => ({
    id: m.id, name: nameOf(m), year: m.seasonYear ?? m.startDate?.year ?? undefined, thumb: m.coverImage?.medium ?? undefined,
    type: m.format ?? null, status: m.status ?? null, episodes: m.episodes ?? null, language: "ja",
  }));
}
export async function searchAnilist(gql: Gql, q: string): Promise<AnilistHit[]> {
  const d = await gql<{ Page: { media: AnilistMedia[] } }>(Q_SEARCH, { q: q.slice(0, 100) });
  return resultatsRecherche(d.Page.media);
}

/** Identifiant YouTube de la bande-annonce (site « youtube » et identifiant de 11 caractères), sinon null. */
export function idBandeAnnonce(t: { id?: string | null; site?: string | null } | null | undefined): string | null {
  return t && String(t.site).toLowerCase() === "youtube" && /^[A-Za-z0-9_-]{11}$/.test(String(t.id)) ? String(t.id) : null;
}
export async function fetchTrailer(gql: Gql, anilistId: number): Promise<string | null> {
  const d = await gql<{ Media: { trailer?: { id?: string | null; site?: string | null } | null } | null }>(Q_TRAILER, { id: anilistId });
  return idBandeAnnonce(d.Media?.trailer);
}
