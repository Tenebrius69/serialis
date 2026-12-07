// Épisodes fournis par un site de dates (TVMaze, BetaSeries) : formes communes et conversions (fonctions pures).

export interface TrackerEpisode {
  season: number; number: number; title?: string | null; summary?: string | null; runtime?: number | null;
  type?: string | null; airdate?: string | null; airstamp?: string | null; trackerId?: string | number | null;
}

export const toType = (t: unknown): string => {
  const v = String(t ?? "regular").toLowerCase();
  if (v === "regular") return "regular";
  if (v.includes("finale")) return v.includes("mid") ? "mid_season_finale" : "finale";
  if (v.includes("special")) return "special";
  return "regular";
};

/** Détecte le format (TVMaze ou BetaSeries) d'un épisode brut. */
export const rawTracker = (e: any): "tvmaze" | "betaseries" =>
  e && ("episode" in e || ("date" in e && !("airdate" in e))) ? "betaseries" : "tvmaze";

/** Épisode brut (TVMaze, BetaSeries) → forme commune ; null si sans numéro. */
export function fromRaw(e: any): TrackerEpisode | null {
  const season = Number(e.season);
  const number = e.number ?? e.episode;
  if (!Number.isFinite(season) || number == null || !Number.isFinite(Number(number))) return null;
  if (rawTracker(e) === "betaseries") {
    return {
      season, number: Number(number), title: e.title ?? e.name ?? null, summary: e.description ?? e.summary ?? null,
      type: "regular", airdate: e.date ?? null, airstamp: e.date ? `${String(e.date).slice(0, 10)}T12:00:00Z` : null,
      trackerId: e.id ?? null,
    };
  }
  return {
    season, number: Number(number), title: e.name ?? e.title ?? null, summary: e.summary ?? null, runtime: e.runtime ?? null,
    type: e.type, airdate: e.airdate || null, airstamp: e.airstamp || null, trackerId: e.id ?? null,
  };
}

/** Anciens formats de seasons_info : { seasons, episodes }, tableau d'épisodes, tableau de saisons. */
export function rawEpisodesOf(data: any): any[] {
  const hasDate = (e: any) => e && (e.airstamp || e.airdate || e.date || e.name || e.title) && e.season != null;
  if (data && !Array.isArray(data) && Array.isArray(data.episodes)) return data.episodes;
  if (Array.isArray(data) && data.length && hasDate(data[0])) return data;
  return [];
}
