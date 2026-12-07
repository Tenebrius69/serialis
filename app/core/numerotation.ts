// Correspondance épisodes Plex / site de dates et écriture des fichiers présents (logique pure, accès aux données injecté).

import { fileInfo, parSaisonNumero } from "./fichiers-plex";
import type { Stockage } from "./stockage";

/** Numérotation continue : le k-ième fichier Plex (hors saison 0) pour le k-ième épisode du site (hors saison 0). */
export async function rankedLeafEpisodes(st: Stockage, seriesId: number, leaves: any[]): Promise<Map<any, { id: number }>> {
  const files = leaves.filter((l) => l.parentIndex > 0 && l.index != null && l.Media?.length).sort(parSaisonNumero);
  const site = await st.episodesSuivisHorsSaison0(seriesId);
  site.sort(parSaisonNumero);
  const out = new Map<any, { id: number }>();
  files.forEach((f, k) => { if (site[k]) out.set(f, { id: site[k].id }); });
  return out;
}

/** Écrit les épisodes présents dans Plex : épisode (créé si le tracker ne le connaît pas), puis son fichier. */
export async function saveLeaves(st: Stockage, seriesId: number, leaves: any[], continuous = false): Promise<void> {
  const present = new Set<number>();
  await st.transaction(async () => {
    const rangs = continuous ? await rankedLeafEpisodes(st, seriesId, leaves) : null;
    for (const leaf of leaves) {
      if (leaf.parentIndex == null || leaf.index == null || !leaf.Media?.length) continue;
      let ep: { id: number } | undefined = rangs?.get(leaf) ?? (rangs && leaf.parentIndex > 0 ? undefined : await st.trouverEpisode(seriesId, leaf.parentIndex, leaf.index));
      if (rangs && !ep && leaf.parentIndex > 0) continue;
      if (!ep) {
        const id = await st.creerEpisode(seriesId, {
          saison: leaf.parentIndex, numero: leaf.index, titre: leaf.title ?? null, dateDiffusion: leaf.originallyAvailableAt ?? null,
          dureeMin: leaf.duration ? Math.round(leaf.duration / 60000) : null,
        });
        ep = { id };
      }
      present.add(ep.id);
      const info = fileInfo(leaf);
      const file = await st.premierFichier(ep.id);
      if (file) await st.majFichier(file.id, info); else await st.creerFichier(ep.id, info);
    }
    // Fichiers disparus de Plex
    for (const r of await st.fichiersDeSerie(seriesId)) if (!present.has(r.episode_id)) await st.supprimerFichier(r.id);
    if (continuous) await st.supprimerEpisodesOrphelins(seriesId);
  });
}
