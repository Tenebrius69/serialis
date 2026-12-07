import { get, post, del, qs } from "./client";
import type { LinkResult, Show, Suggestions, SearchHit, Srv } from "./types";

export const apiBibliotheque = {
  library: () => get<Show[]>("/api/library"),
  addShow: (s: Record<string, unknown>) => post<{ success: boolean; status: string; id: number }>("/api/library", s),
  deleteShow: (key: string) => del(`/api/library/${encodeURIComponent(key)}`),
  resetLibrary: () => del("/api/library", { confirm: "REINITIALISER" }),
  setNumbering: (id: number, numbering: "absolute" | null) => post(`/api/library/${id}/numbering`, { numbering }),
  setAgent: (id: number, agent: string | null) => post(`/api/library/${id}/agent`, { agent }),
  setStreaming: (id: number, url: string | null) => post(`/api/library/${id}/streaming-url`, { url }),
  preview: (service: string, id: number) => get<{ name: string; year: string | null; episodes: number }>(`/api/search/${service}/${id}`),
  previewImdb: (tt: string) => get<{ id: number; name: string; year: string | null; episodes: number }>(`/api/search/imdb/${encodeURIComponent(tt)}`),
  suggestions: (id: number) => get<Suggestions>(`/api/library/${id}/suggestions`),
  search: (service: string, q: string) => get<SearchHit[]>(`/api/search/${service}?${qs({ q })}`),
  link: (key: string, body: { tvmaze_id?: number | string; betaseries_id?: number | string; anilist_id?: number | string }) =>
    post<LinkResult>(`/api/library/link/${encodeURIComponent(key)}`, body),
  syncShow: (key: string) => post<Record<string, unknown>>(`/api/library/sync/${encodeURIComponent(key)}`),
  syncPlexShow: (key: string, srv?: Srv) => post(`/api/library/${encodeURIComponent(key)}/sync-plex`, srv ?? {}),
  updateServerInfo: (srv: Srv) => post<{ updatedCount: number }>("/api/library/update-server-info", srv),
  setFavorite: (id: number, favorite: boolean) => post(`/api/library/${id}/favorite`, { favorite }),
};
