// Audit d'une série : relecture de la fiche Plex, épisodes présents, épisodes du site de dates, écriture (ou calcul en mémoire).
// Aucun réseau ni base ici : les lectures passent par `SourcesAudit`, les écritures par `Stockage` (le serveur PC et la PWA fournissent chacun les leurs).

import { extractPlexIds } from "./identifiants";
import { saveLeaves } from "./numerotation";
import { auditEnMemoire } from "./audits";
import type { TrackerEpisode } from "./episodes";
import type { Stockage } from "./stockage";

/** Lectures externes injectées (réseau côté serveur, fetch du navigateur côté PWA). */
export interface SourcesAudit {
  /** Lit un chemin du serveur Plex déjà associé à l'accès de la série (ex. `/library/metadata/12`) ; null si Plex ne répond pas. */
  plexJson(chemin: string): Promise<any | null>;
  /** Épisodes du site de dates choisi (`anilist`, `betaseries` ou autre = TVMaze). */
  episodesSite(tracker: string | undefined): Promise<TrackerEpisode[]>;
}

/** Relit la fiche Plex : Plex fait foi pour le titre, le titre d'origine, l'année, le résumé, l'affiche et les identifiants TVDB / TMDB / IMDb (remplacés s'ils diffèrent). Les réglages propres à Sérialis ne sont pas touchés.
 * `show` est mis à jour sur place ; `surAfficheChangee` est appelé si l'affiche change (purge des miniatures côté serveur). Renvoie la section Plex ou null. */
export async function enrichirDepuisPlex(
  st: Stockage, src: Pick<SourcesAudit, "plexJson">, show: Record<string, any>, surAfficheChangee?: () => void,
): Promise<string | null> {
  const data = await src.plexJson(`/library/metadata/${show.rating_key}`);
  const metadata = data?.MediaContainer?.Metadata?.[0];
  if (!metadata) return null;
  const ids = extractPlexIds(metadata);
  const wanted: Record<string, unknown> = {
    title: metadata.title || undefined, original_title: metadata.originalTitle || undefined,
    year: metadata.year || undefined, summary: metadata.summary || undefined, thumb: metadata.thumb || undefined,
    tvdb_id: ids.tvdb || undefined, tmdb_id: ids.tmdb || undefined, imdb_id: ids.imdb || undefined,
  };
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(wanted)) if (v !== undefined && String(show[k] ?? "") !== String(v)) patch[k] = v;
  if (Object.keys(patch).length) {
    await st.majSerie(show.id, patch);
    Object.assign(show, patch);
    if ("thumb" in patch) surAfficheChangee?.();
  }
  return metadata.librarySectionID != null ? String(metadata.librarySectionID) : null;
}

/** Site de dates demandé (`wanted`, passé à `episodesSite`) et nom du site réellement utilisé pour étiqueter les épisodes. */
export function choisirSite(show: Record<string, any>, tracker: string | undefined, bsKey: string | null) {
  const wanted = show.preferred_agent || (show.anilist_id && !show.tvmaze_id && !show.betaseries_id ? "anilist" : tracker);
  const nom = wanted === "anilist" && show.anilist_id ? "anilist" : wanted === "betaseries" && bsKey ? "betaseries" : "tvmaze";
  return { wanted: wanted as string | undefined, nom };
}

export type ResultatAudit = { ecrit: true } | { ecrit: false; audit: any };

/**
 * Compare les épisodes du site de dates avec ceux du serveur Plex.
 * `persist` écrit en un seul bloc (épisodes du site, fichiers, section, date d'audit) ; sans persist, calcul en mémoire seulement.
 * Renvoie null si Plex ne répond pas ; les erreurs sont propagées (l'appelant les journalise).
 */
export async function auditerSerie(
  st: Stockage, src: SourcesAudit, show: Record<string, any>, sourceId: number | null | undefined,
  tracker: string | undefined, bsKey: string | null, persist: boolean,
  options: { urlAffiche: (show: any) => string | null; surAfficheChangee?: () => void },
): Promise<ResultatAudit | null> {
  let librarySectionID = await enrichirDepuisPlex(st, src, show, options.surAfficheChangee);

  const leaves = await src.plexJson(`/library/metadata/${show.rating_key}/allLeaves`);
  if (!leaves) return null;
  librarySectionID ??= leaves.MediaContainer.librarySectionID?.toString() ?? null;
  const leafList: any[] = leaves.MediaContainer.Metadata || [];

  const { wanted, nom } = choisirSite(show, tracker, bsKey);
  const episodes = await src.episodesSite(wanted);

  if (persist) {
    await st.transaction(async () => {
      if (episodes.length) await st.ecrireEpisodesSite(show.id, nom, episodes, { prune: true });
      await saveLeaves(st, show.id, leafList, show.numbering === "absolute");
      await st.definirSection(show.id, sourceId, librarySectionID);
      await st.marquerAudite(show.id);
    });
    return { ecrit: true };
  }
  return { ecrit: false, audit: auditEnMemoire(show, episodes, leafList, librarySectionID, options.urlAffiche) };
}
