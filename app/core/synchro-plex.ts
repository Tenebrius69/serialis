// Synchronisation Plex, logique pure partagée serveur PC / PWA : lecture des sections et des séries (réponses JSON de Plex)
// et plan d'une section (quoi ajouter, reprendre, rattacher, retirer). Aucun réseau ni base ici.

/** Lecteur Plex injecté : chemin -> JSON, ou null si Plex ne répond pas. */
export type LecturePlex = (chemin: string) => Promise<any | null>;

/** Sections de type série, d'après la réponse de `/library/sections`. */
export const sectionsSeries = (data: any): any[] => (data?.MediaContainer?.Directory || []).filter((d: any) => d.type === "show");

/** Éléments d'une section (`/library/sections/{clé}/all`). */
export const elementsSection = (data: any): any[] => data?.MediaContainer?.Metadata || [];

/** Chemin de la liste d'une section ; la clé est encodée. */
export const cheminSection = (cle: string | number) => `/library/sections/${encodeURIComponent(String(cle))}/all`;

/** Série d'une section telle que la montre le panneau « Ajouter depuis Plex ». */
export const resumeSerie = (m: any) =>
  ({ ratingKey: String(m.ratingKey), title: m.title, year: m.year, thumb: m.thumb, summary: m.summary, episodes: Number(m.leafCount) || 0 });

/** Clés de séries valides pour une requête par lots (lettres, chiffres, tirets). */
export const clesValides = (cles: string[], max = 10) => cles.length > 0 && cles.length <= max && cles.every((k) => /^[A-Za-z0-9-]{1,40}$/.test(k));

/** Chemin de métadonnées par lots (Plex accepte plusieurs clés séparées par des virgules). */
export const cheminMetadonneesLot = (cles: string[]) => `/library/metadata/${cles.join(",")}`;

/** Nombre d'épisodes (`leafCount`) de chaque série d'une réponse de métadonnées. */
export const episodesParCle = (data: any) =>
  ((data?.MediaContainer?.Metadata ?? []) as any[]).map((m) => ({ ratingKey: String(m.ratingKey), episodes: Number(m.leafCount) || 0 }));

/** Lit les métadonnées de plusieurs séries par lots ; une réponse manquante donne null pour son lot. */
export async function lireMetadonneesParLots(lire: LecturePlex, cles: string[], taille = 10): Promise<{ lot: string[]; data: any | null }[]> {
  const sortie: { lot: string[]; data: any | null }[] = [];
  for (let i = 0; i < cles.length; i += taille) {
    const lot = cles.slice(i, i + taille);
    if (!clesValides(lot, taille)) throw new Error("Clé de série invalide");
    sortie.push({ lot, data: await lire(cheminMetadonneesLot(lot)) });
  }
  return sortie;
}

/** Série déjà connue localement (colonnes utiles au plan). `leaf_count` est facultatif (PWA). */
export interface SerieLocale {
  id: number; rating_key: string; plex_updated_at: number | null; removed_at: string | null;
  section_id: number | null; audited_at: string | null; leaf_count?: number | null;
}

export interface PlanSection<L extends SerieLocale = SerieLocale> {
  /** Séries de Plex inconnues ici, à ajouter (seulement si `addNew` et section déjà suivie). */
  nouveaux: any[];
  /** Séries connues présentes dans Plex : à rattacher à la section (section_id nul), à réactiver (removed_at), à reprendre (modifiées ou jamais auditées). */
  existants: { ligne: L; item: any; rattacher: boolean; reactiver: boolean; reprendre: boolean }[];
  /** Séries de la section absentes de Plex, à marquer retirées. */
  retires: L[];
  inchanges: number;
  /** Séries nouvelles non ajoutées (section non suivie ou ajout désactivé). */
  disponibles: number;
}

/**
 * Plan d'une section. Règles du serveur PC (décision du propriétaire, 2026-11-22) : les séries nouvelles ne sont ajoutées que dans une section
 * déjà suivie (`suivie`) et si `addNew` ; une série modifiée dans Plex (`updatedAt` différent) ou jamais auditée est reprise ;
 * une série de la section absente de Plex est retirée.
 */
export function planifierSection<L extends SerieLocale>(
  items: any[], locales: L[], idSection: number, opts: { addNew: boolean; suivie: boolean },
): PlanSection<L> {
  const parCle = new Map(locales.map((l) => [l.rating_key, l]));
  const vus = new Set<string>();
  const plan: PlanSection<L> = { nouveaux: [], existants: [], retires: [], inchanges: 0, disponibles: 0 };
  for (const it of items) {
    const rk = String(it.ratingKey);
    vus.add(rk);
    const ligne = parCle.get(rk);
    if (!ligne) {
      if (!opts.addNew || !opts.suivie) plan.disponibles++;
      else plan.nouveaux.push(it);
      continue;
    }
    const feuillesChangees = ligne.leaf_count != null && it.leafCount != null && Number(ligne.leaf_count) !== Number(it.leafCount);
    const reprendre = Number(ligne.plex_updated_at ?? -1) !== Number(it.updatedAt ?? -1) || !ligne.audited_at || feuillesChangees;
    plan.existants.push({ ligne, item: it, rattacher: ligne.section_id == null, reactiver: !!ligne.removed_at, reprendre });
    if (!reprendre) plan.inchanges++;
  }
  for (const l of locales) if (l.section_id === idSection && !l.removed_at && !vus.has(l.rating_key)) plan.retires.push(l);
  return plan;
}
