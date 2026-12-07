// Identifiants externes (fonctions pures).

export const ID_SERVICES = ["tvdb", "tmdb", "imdb", "tvmaze", "betaseries", "trakt"] as const;

/** Identifiants (tvdb, tmdb, imdb) lus dans les métadonnées Plex. */
export function extractPlexIds(metadata: any) {
  const ids: { tvdb?: number; tmdb?: number; imdb?: string } = {};
  for (const g of metadata.Guid || []) {
    if (g.id?.startsWith("tvdb://") || g.id?.startsWith("thetvdb://")) ids.tvdb = parseInt(g.id.split("://")[1], 10);
    if (g.id?.startsWith("imdb://")) ids.imdb = g.id.split("://")[1];
    if (g.id?.startsWith("tmdb://")) ids.tmdb = parseInt(g.id.split("://")[1], 10);
  }
  const guid: string | undefined = metadata.guid;
  if (guid?.startsWith("com.plexapp.agents.thetvdb://") && !ids.tvdb) ids.tvdb = parseInt(guid.split("://")[1].split("?")[0], 10);
  if (guid?.startsWith("com.plexapp.agents.themoviedb://") && !ids.tmdb) ids.tmdb = parseInt(guid.split("://")[1].split("?")[0], 10);
  return ids;
}
