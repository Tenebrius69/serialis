// Correspondance fichiers Plex / épisodes : lecture des caractéristiques et tri (fonctions pures).

/** Caractéristiques techniques d'un épisode lues dans allLeaves (Media[0], Part[0]). */
export function fileInfo(leaf: any) {
  const m = leaf.Media?.[0] ?? {};
  const part = m.Part?.[0] ?? {};
  const video = (part.Stream || []).find((x: any) => x.streamType === 1);
  let hdr: string | null = null;
  if (video?.DOVIPresent) hdr = "Dolby Vision";
  else if (video?.colorTrc === "smpte2084") hdr = "HDR10";
  else if (video?.colorTrc === "arib-std-b67") hdr = "HLG";
  else if (m.videoDynamicRange && String(m.videoDynamicRange).toLowerCase() !== "sdr") hdr = String(m.videoDynamicRange);
  const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    resolution: m.videoResolution != null ? String(m.videoResolution) : null,
    container: m.container ?? part.container ?? null,
    video_codec: m.videoCodec ?? null, video_profile: m.videoProfile ?? null, hdr,
    audio_codec: m.audioCodec ?? null, audio_channels: num(m.audioChannels),
    framerate: m.videoFrameRate != null ? String(m.videoFrameRate) : null,
    bitrate_kbps: num(m.bitrate), size_bytes: num(part.size), duration_ms: num(m.duration ?? part.duration),
    watched: (leaf.viewCount || 0) > 0 ? 1 : 0, plex_updated_at: num(leaf.updatedAt),
    plex_rating_key: leaf.ratingKey != null ? String(leaf.ratingKey) : null,
  };
}

export const parSaisonNumero = (a: any, b: any) => (a.parentIndex ?? a.season_number) - (b.parentIndex ?? b.season_number) || (a.index ?? a.episode_number) - (b.index ?? b.episode_number);
