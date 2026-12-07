// Forme « audit » d'une série (épisodes du site de dates comparés aux fichiers Plex) : assemblage pur, sans accès aux données.

import { fileInfo, parSaisonNumero } from "./fichiers-plex";

/** Ligne épisode + premier fichier (une par épisode suivi par un site de dates). */
export interface LigneAudit {
  series_id: number; s: number; n: number; title: string | null; air_date: string | null; air_at_utc: string | null;
  resolution: string | null; watched: number | null; container: string | null; video_codec: string | null; hdr: string | null;
  audio_codec: string | null; audio_channels: number | null; fid: number | null; streams_read_at: string | null;
}

/** Ligne de flux (audio ou sous-titres) d'un fichier. */
export interface LigneFlux {
  file_id: number; stream_type: string; language_code: string | null; codec: string | null;
  is_forced: number | null; is_sdh: number | null; is_external: number | null;
}

/** Résultat d'audit (forme historique + champs techniques) ; `urlAffiche` donne l'adresse d'affiche d'une série. */
export function assemblerAudits(
  shows: Record<string, any>[], rows: LigneAudit[], sRows: LigneFlux[],
  urlAffiche: (show: any) => string | null, maintenant = Date.now(),
): any[] {
  if (!shows.length) return [];
  const byId = new Map<number, Map<number, any[]>>();
  const streams = new Map<number, { audio: string[]; subs: any[] }>();
  for (const x of sRows) {
    if (!streams.has(x.file_id)) streams.set(x.file_id, { audio: [], subs: [] });
    const g = streams.get(x.file_id)!;
    if (x.stream_type === "audio") g.audio.push(x.language_code ?? "");
    else g.subs.push({ language: x.language_code ?? "", codec: x.codec ?? null, forced: !!x.is_forced, sdh: !!x.is_sdh, external: !!x.is_external });
  }
  for (const r of rows) {
    if (!byId.has(r.series_id)) byId.set(r.series_id, new Map());
    const seasons = byId.get(r.series_id)!;
    if (!seasons.has(r.s)) seasons.set(r.s, []);
    seasons.get(r.s)!.push({
      season: r.s, number: r.n, title: r.title, airdate: r.air_date, airstamp: r.air_at_utc,
      isAired: !!r.air_at_utc && new Date(r.air_at_utc).getTime() <= maintenant,
      isDownloaded: r.fid != null, quality: r.resolution ?? undefined, isWatched: !!r.watched,
      container: r.container ?? undefined, video_codec: r.video_codec ?? undefined, hdr: r.hdr ?? undefined,
      audio_codec: r.audio_codec ?? undefined, audio_channels: r.audio_channels ?? undefined,
      streams_read: r.fid != null && r.streams_read_at != null,
      audio_languages: streams.get(r.fid as number)?.audio, subtitles: streams.get(r.fid as number)?.subs,
    });
  }
  return shows.map((show) => ({
    id: show.id, rating_key: show.rating_key, librarySectionID: show.section_key ?? null, title: show.title,
    thumb: urlAffiche(show), status: show.status,
    seasons: [...(byId.get(show.id)?.entries() ?? [])].sort((a, b) => a[0] - b[0]).map(([season, episodes]) => ({ season, episodes })),
  }));
}

/** Comparaison « à blanc » (sans écriture) des épisodes du site avec les fichiers Plex d'une série. */
export function auditEnMemoire(
  show: Record<string, any>, episodes: any[], leafList: any[], librarySectionID: string | null,
  urlAffiche: (show: any) => string | null, now = new Date(),
) {
  const plexMap = new Map<string, any>(leafList.map((e: any) => [`${e.parentIndex}-${e.index}`, e]));
  const rangPlex = new Map<string, any>();
  if (show.numbering === "absolute") {
    const fich = leafList.filter((l) => l.parentIndex > 0 && l.index != null).sort(parSaisonNumero);
    const site = episodes.filter((e: any) => e.season > 0).sort((a: any, b: any) => a.season - b.season || a.number - b.number);
    fich.forEach((f, k) => { if (site[k]) rangPlex.set(`${site[k].season}-${site[k].number}`, f); });
  }
  const bySeason = new Map<number, any>();
  for (const ep of episodes) {
    if (!bySeason.has(ep.season)) bySeason.set(ep.season, { season: ep.season, episodes: [] });
    const plexEp = show.numbering === "absolute" && ep.season > 0 ? rangPlex.get(`${ep.season}-${ep.number}`) : plexMap.get(`${ep.season}-${ep.number}`);
    const info = plexEp ? fileInfo(plexEp) : null;
    bySeason.get(ep.season).episodes.push({
      season: ep.season, number: ep.number, title: ep.title, airdate: ep.airdate, airstamp: ep.airstamp,
      isAired: !!ep.airstamp && new Date(ep.airstamp) <= now,
      isDownloaded: !!plexEp, quality: info?.resolution ?? undefined, isWatched: !!info?.watched,
      container: info?.container ?? undefined, video_codec: info?.video_codec ?? undefined, hdr: info?.hdr ?? undefined,
      audio_codec: info?.audio_codec ?? undefined, audio_channels: info?.audio_channels ?? undefined,
    });
  }
  return {
    id: show.id, rating_key: show.rating_key, librarySectionID, title: show.title,
    thumb: urlAffiche(show), status: show.status,
    seasons: [...bySeason.values()].sort((a, b) => a.season - b.season),
  };
}
