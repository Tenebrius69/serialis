import { setShowFields, Show } from "../data/db";
import { timedFetch } from "./fetch";

const API = "https://api.betaseries.com";
const HEADERS = { Accept: "application/json", "X-BetaSeries-Version": "3.0" };

async function bs(path: string, params: Record<string, string | number>, key: string) {
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), key });
  const res = await timedFetch(`${API}${path}?${qs}`, { headers: HEADERS }, 10000);
  return res.ok ? ((await res.json()) as any) : null;
}

export async function searchShows(title: string, key: string): Promise<any[]> {
  return (await bs("/shows/search", { title }, key))?.shows || [];
}

/** Identifiant BetaSeries de la série : connu, sinon premier résultat de la recherche par titre ; mémorisé en base. */
export async function ensureBetaSeriesId(show: Show, key: string): Promise<number | null> {
  if (show.betaseries_id) return show.betaseries_id;
  const id = (await searchShows(show.title, key))[0]?.id ?? null;
  if (id) {
    setShowFields(show.id, { betaseries_id: id });
    show.betaseries_id = id;
  }
  return id;
}

async function fetchEpisodes(id: number, key: string): Promise<any[] | null> {
  const data = await bs("/shows/episodes", { id }, key);
  return data ? data.episodes || [] : null;
}

export async function fetchAuditEpisodes(id: number, key: string) {
  const eps = (await fetchEpisodes(id, key)) || [];
  return eps.map((e: any) => ({
    season: e.season, number: e.episode, title: e.title, airdate: e.date,
    airstamp: e.date ? `${String(e.date).slice(0, 10)}T12:00:00Z` : null,
    trackerId: e.id, summary: e.description,
  }));
}

/** Résumé des saisons + épisodes bruts (format de `seasons_info`). */
export async function fetchSeasonsInfo(id: number, key: string) {
  try {
    const episodes = await fetchEpisodes(id, key);
    if (!episodes) return null;
    const now = new Date();
    const bySeason = new Map<number, any[]>();
    for (const ep of episodes) {
      if (!bySeason.has(ep.season)) bySeason.set(ep.season, []);
      bySeason.get(ep.season)!.push(ep);
    }
    const seasons = [...bySeason.entries()].map(([number, eps]) => {
      const times = eps.filter((e) => e.date).map((e) => new Date(e.date).getTime()).sort((a, b) => a - b);
      let status = "future";
      if (times.length && times[0] <= now.getTime()) status = times[times.length - 1] < now.getTime() ? "past" : "current";
      return { number, aired: eps.filter((e) => e.date && new Date(e.date) <= now).length, total: eps.length, status };
    });
    return { seasons, episodes };
  } catch {
    return null;
  }
}
