export interface Show {
  id: number; rating_key: string; title: string; year: number | null; thumb: string | null; summary: string | null;
  tvmaze_id: number | null; betaseries_id: number | null; anilist_id?: number | null; tmdb_id: number | null; tvdb_id: number | null;
  status: string | null; preferred_agent: string | null; numbering?: string | null; streaming_url: string | null;
  added_at?: string; last_audit_at?: string | null; favorite?: number;
  missing_count?: number; partage?: boolean; source_name?: string | null; section_title?: string | null; categories?: string[]; removed_at?: string | null;
}
export interface WatchEpisode { key: string; season: number; number: number; title: string; summary: string; duration: number; offset: number; watched: boolean }
export interface AgendaItem {
  id: number | string; ratingKey: string; showTitle: string; episodeTitle?: string; season?: number; number?: number;
  airdate?: string | null; airstamp?: string | null; summary?: string; thumb?: string | null; isPrevisional: boolean;
  isDownloaded?: boolean; isWatched?: boolean; quality?: string; chez?: string;
}
export interface AuditEpisode {
  season: number; number: number; name?: string; title?: string; airstamp?: string;
  isAired: boolean; isDownloaded: boolean; isWatched: boolean; quality?: string;
  container?: string; video_codec?: string; hdr?: string; audio_codec?: string; audio_channels?: number;
  streams_read?: boolean; audio_languages?: string[]; subtitles?: SubTrack[];
  disponibleChez?: { source: number; nom: string; qualite?: string }[];
}
export interface SubTrack { language: string; codec: string | null; forced: boolean; sdh: boolean; external: boolean }
export interface IncrementalResult { added: number; modified: number; removed: number; failed: number; unchanged: number; available: number; seconds: number }
export interface SyncRun { id: number; source_name: string | null; kind: string; started_at: string; finished_at: string | null; added: number; modified: number; removed: number; failed: number }
export interface StreamsResult { processed: number; audio: number; subtitle: number; failed: number; remaining: number }
export interface AuditShow {
  id: number; rating_key: string; title: string; thumb: string | null; status: string | null;
  seasons: { season: number; episodes: AuditEpisode[] }[];
  /** Saisons présentes dans Plex (saison 0 comprise) sans épisode suivi ; fourni par la fiche d'une série seulement. */
  plexOnlySeasons?: { season: number; files: number }[];
}
export type IdentKind = "unlinked" | "numbering" | "doubtful";
export interface IdentItem {
  id: number; rating_key: string; title: string; year: number | null; thumb: string | null; section_title: string | null;
  kinds: IdentKind[]; reasons: string[]; hasIds: boolean; plexOnlySeasons: number[]; siteFirstYear: number | null;
}
export interface Identification { counts: Record<IdentKind, number>; items: IdentItem[]; confirmedItems?: IdentItem[]; pendingTypes?: number }
export interface IdentDetail {
  id: number; title: string; year: number | null; section_title: string | null; categories: string[];
  plex: { seasons: { season: number; files: number; onSite: boolean }[]; files: number };
  site: { service: "tvmaze" | "betaseries" | "anilist"; ext_id: string; name: string | null; year: string | null; network: string | null; type: string | null; language: string | null; status: string | null; image: string | null; url: string | null;
    episodes: number; present: number; missing: number; seasons: { season: number; total: number; present: number }[] } | null;
  numbering?: string | null; numberingHint?: boolean;
}
export interface LinkResult { success: true; name: string; year: string | null; network: string | null; episodes: number; present: number; missing: number; alsoLinked: string | null }
export interface TypesResult { checked: number; notAnimation: number; failed: number; remaining: number }
export interface RelinkResult { tried: number; linked: number; viaAnilist?: number; conflicts: number; failed: number; notFound: number; remaining: number }
export interface AuditLast { data: AuditShow[]; tracker: string; updated_at?: string }
export interface ApiKey {
  service: string; api_key: string; secret_key: string;
  stats: { linked: number; total: number; sync_ok: boolean; last_sync?: string };
}
export interface SearchHit { id: number | string; name: string; year?: string | number; thumb?: string; network?: string; type?: string | null; language?: string | null; status?: string | null; episodes?: number | null }
export interface Suggestion { service: "tvmaze" | "anilist"; id: number; name: string; year: string | null; episodes: number; raison: string }
export interface Suggestions { plex: { title: string; year: number | null; originalTitle: string | null }; suggestions: Suggestion[] }
export interface SourceInfo {
  id: string; name: string; role: "dates et épisodes" | "identifiants" | "bibliothèque"; covers: string[]; account: boolean; key: "aucune" | "facultative" | "requise";
  state: "active" | "désactivée" | "disponible" | "écartée"; note: string; limits: string | null; licence: string | null; url: string; linked: number; updatedAt: string | null;
}
export interface SyncState { current: number; total: number; active: boolean; label?: string }
export interface AuthStatus { configured: boolean; authenticated: boolean; required: boolean; installation?: boolean; codeRequired?: boolean }
export type Settings = Record<string, string>;
export interface PlexSection { key: string; title: string; type: string; refreshing?: boolean }
export interface PlexItem { ratingKey: string; title: string; year?: number; thumb?: string; summary?: string; episodes?: number }
export interface Srv { source: number }
export interface ServeurPartage { clientIdentifier: string; name: string; owner: string; added: boolean; state?: string; pausedUntil?: string; lecture?: boolean; rythme?: string }
export interface PlafondsLecture { simultanees: number; qualite: 480 | 720 | 1080; debitMb: number; heures: number; goMax: number }
export interface SectionAmi { key: string; title: string }
export interface SerieAmi { ratingKey: string; title: string; year?: number; episodes: number; choisie: boolean }
export interface AjoutAmi { clientIdentifier: string; name: string; owner: string; sections: SectionAmi[] }
export interface BilanServeurAmi { source: string; ok: boolean; series: number; retirees: number; complet: boolean; episodes?: number; erreur?: string }
export interface BilanAmis { revocations: number; serveurs: BilanServeurAmi[] }
