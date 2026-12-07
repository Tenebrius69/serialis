import { del, get, post, qs } from "./client";
import { apiAmis } from "./raccord-amis";
import type { IncrementalResult, SyncRun, StreamsResult, SyncState, WatchEpisode, PlexSection, PlexItem, Srv } from "./types";

export const apiPlex = {
  ...apiAmis,
  syncIncremental: (srv: Srv, add_new = true) => post<IncrementalResult>("/api/sync/plex/incremental", { ...srv, add_new }),
  syncRuns: () => get<SyncRun[]>("/api/sync/runs"),
  syncStreams: (srv?: Srv, limit?: number) => post<StreamsResult>(`/api/sync/streams${limit ? `?limit=${limit}` : ""}`, srv ?? {}),
  progress: () => get<Record<string, SyncState>>("/api/sync/progress"),
  syncService: (service: string, module: "library" | "agenda" | "audit") => post<unknown>(`/api/sync/${service}/${module}`),
  trailer: (id: number, saison?: number) => get<{ youtube: string | null; recherche: string }>(`/api/library/${id}/trailer${saison ? `?saison=${saison}` : ""}`),
  plexPin: (strong = false) => post<{ id: number; code: string; authUrl?: string }>("/api/plex/pin", { strong }),
  watchEpisodes: (serie: number) => get<WatchEpisode[]>(`/api/watch/serie/${serie}`),
  watchStart: (serie: number, episode: string) => post<{ id: string; src: string }>("/api/watch/start", { serie, episode }),
  watchStop: (id: string) => { fetch("/api/watch/stop", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => { /* la lecture s'arrêtera seule */ }); },
  plexStatus: () => get<{ connected: boolean; name?: string; source?: number }>("/api/plex/status"),
  plexDisconnect: () => post("/api/plex/disconnect"),
  plexConnect: (token: string, id?: string) => post<{ server?: { name: string; source: number }; choices?: { id: string; name: string }[] }>("/api/plex/connect", { token, id }),
  plexPinCheck: (id: number) => get<{ authToken?: string | null }>(`/api/plex/pin/${id}`),
  plexUser: (token: string) => get<{ username?: string; title?: string }>("/api/plex/user", { "X-Plex-Token": token }),
  plexSections: (s: Srv) => get<PlexSection[]>(`/api/plex/sections?${qs({ source: String(s.source) })}`),
  plexItems: (s: Srv, sectionKey: string) =>
    get<PlexItem[]>(`/api/plex/sections/${encodeURIComponent(sectionKey)}/items?${qs({ source: String(s.source) })}`),
  plexEpisodes: (s: Srv, keys: string[]) => get<{ ratingKey: string; episodes: number }[]>(`/api/plex/episodes?${qs({ keys: keys.join(","), source: String(s.source) })}`),
  plexScanAll: (s: Srv) => post<{ count: number }>("/api/plex/scan/all", s),
  plexScan: (id: string, s: Srv) => post(`/api/plex/scan/${encodeURIComponent(id)}`, s),
  plexRefresh: (key: string, s: Srv) => post(`/api/plex/refresh/${encodeURIComponent(key)}`, s),
};
