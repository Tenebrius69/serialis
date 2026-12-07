// Interface d'accès aux données du catalogue, injectée dans le cœur.
// Le serveur PC la remplit avec SQLite (server/data/stockage-sqlite.ts) ; la PWA autonome la remplira avec IndexedDB.
// Toutes les méthodes sont asynchrones (IndexedDB l'exige) ; le cœur n'importe ni base ni réseau.

import type { fileInfo } from "./fichiers-plex";
import type { TrackerEpisode } from "./episodes";

export type InfoFichier = ReturnType<typeof fileInfo>;

/** Épisode connu d'un site de dates (tracker non nul). */
export interface EpisodeSite { id: number; season_number: number; episode_number: number }

export interface NouvelEpisode { saison: number; numero: number; titre: string | null; dateDiffusion: string | null; dureeMin: number | null }

export interface FichierExistant { id: number; plex_updated_at: number | null; plex_rating_key: string | null }

export interface SaisonPlexSeule { season: number; files: number }

/** Séries actives avec section, pour le calcul de l'identification. */
export interface SerieIdent {
  id: number; rating_key: string; title: string; year: number | null; thumb: string | null; kind: string | null;
  section_title: string | null; confirmed_sig: string | null;
}
/** Un épisode (saison 1 et plus) : date retenue (date de diffusion, sinon horodatage UTC), nombre de fichiers, suivi ou non par un site de dates. */
export interface EpisodeIdent { series_id: number; season_number: number; tracked: boolean; date: string | null; files: number }
/** Données brutes de l'identification : le calcul (liaison, saisons hors site, doutes) est fait dans core/identification.ts. */
export interface DonneesIdent {
  series: SerieIdent[];
  externes: { series_id: number; service: string; value: string }[];
  categories: { series_id: number; name: string }[];
  episodes: EpisodeIdent[];
}

export interface Stockage {
  /** Exécute `fn` en un seul bloc : tout est écrit, ou rien (annulation si `fn` échoue). */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  /** Épisodes des sites de dates de la série, saisons 1 et plus (hors saison 0). */
  episodesSuivisHorsSaison0(serieId: number): Promise<EpisodeSite[]>;
  trouverEpisode(serieId: number, saison: number, numero: number): Promise<{ id: number } | undefined>;
  creerEpisode(serieId: number, e: NouvelEpisode): Promise<number>;
  premierFichier(episodeId: number): Promise<FichierExistant | undefined>;
  creerFichier(episodeId: number, info: InfoFichier): Promise<void>;
  /** Met à jour le fichier ; les flux audio / sous-titres lus ne sont invalidés que si le fichier Plex a changé. */
  majFichier(fichierId: number, info: InfoFichier): Promise<void>;
  fichiersDeSerie(serieId: number): Promise<{ id: number; episode_id: number }[]>;
  supprimerFichier(fichierId: number): Promise<void>;
  /** Supprime les épisodes (saison 1 et plus) que ni un site de dates ni un fichier ne justifient. */
  supprimerEpisodesOrphelins(serieId: number): Promise<void>;
  /** Saisons ayant des fichiers (saison 0 comprise) mais aucun épisode suivi par un site de dates. */
  saisonsSeulementPlex(serieId: number): Promise<SaisonPlexSeule[]>;
  /** Écrit (ou met à jour) les épisodes fournis par un site de dates ; `prune` supprime ceux que le site ne connaît plus et qui n'ont pas de fichier. */
  ecrireEpisodesSite(serieId: number, tracker: string, episodes: TrackerEpisode[], opts: { prune?: boolean }): Promise<void>;
  /** Rattache la série à la section Plex (créée au besoin) ; sans effet si l'un des deux manque. */
  definirSection(serieId: number, sourceId: number | null | undefined, plexKey: string | null): Promise<void>;
  /** Date de dernier audit = maintenant. */
  marquerAudite(serieId: number): Promise<void>;
  /** Met à jour des champs de la fiche série (titre, année, résumé, affiche, identifiants externes…). */
  majSerie(serieId: number, champs: Record<string, unknown>): Promise<void>;
  /** Lecture brute pour l'identification (séries triées par titre sans tenir compte de la casse). */
  donneesIdentification(): Promise<DonneesIdent>;
}
