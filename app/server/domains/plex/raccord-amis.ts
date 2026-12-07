import { db, type Show } from "../../data/db";
import { HttpError } from "../../http/http";
import type { DepsAmi } from "../../sources/fetch";

/**
 * Raccord « amis » côté domaine, version sans serveurs partagés : équivalents inertes.
 * Toute série lue passe par le profil Plex local ; aucune lecture, affiche ni analyse d'un serveur tiers.
 */
export interface PlafondsLecture { simultanees: number; qualite: 480 | 720 | 1080; debitMb: number; heures: number; goMax: number }
const PLAFONDS: PlafondsLecture = { simultanees: 1, qualite: 720, debitMb: 4, heures: 4, goMax: 8 };

/** Source possédée ? (une série sans source est traitée comme possédée). */
export const sourcePossedee = (sourceId: number | null | undefined): boolean =>
  !sourceId || (db.prepare("SELECT owned FROM sources WHERE id = ?").get(sourceId) as any)?.owned !== 0;

/** Accès Plex enregistré pour la série (sinon null : l'appelant choisit le repli). */
export function accesPlexSerie(show: { source_id?: number | null; server_url?: string | null; server_token?: string | null }): { url: string; token: string } | null {
  if (!sourcePossedee(show.source_id)) return null;
  return show.server_url && show.server_token ? { url: show.server_url, token: show.server_token } : null;
}

export const depsReseau: DepsAmi = {};
export const lectureAmiPermise = (_sourceId: number): boolean => false;
export const lirePlafondsLecture = (): PlafondsLecture => ({ ...PLAFONDS });
export const marquerAccesPerdu = (_sourceId: number): void => {};
export const memoriserJetonCompte = (_jeton: string): void => {};
export const oublierJetonCompte = (): void => {};
export const refuse = (_e: unknown): boolean => false;
export async function lireAmi(_sourceId: number, _machine: string, _url: string, _jeton: string, _chemin: string): Promise<any> {
  throw new HttpError(403, "Lecture non autorisée pour ce serveur");
}
export async function afficheAmi(_serieId: number, _sourceId: number, _thumb: string | null, _demande: unknown): Promise<{ type: string; fichier?: string; corps?: Buffer } | null> {
  return null;
}
export async function analyserSerieAmi(_show: Show, _o: unknown): Promise<void> {
  throw new HttpError(403, "Série d'un serveur partagé : lecture refusée");
}
export async function analyserAmisEnSerie(_shows: Show[], _faire: (s: Show) => Promise<void>, _pas?: (n: number) => void): Promise<number> {
  return 0;
}
