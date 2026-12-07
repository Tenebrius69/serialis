export * from "./types";
export { ApiError, AUTH_EVENT, rearmerAuth, ACTIVITE_EVENT, activitesEnCours, enActivite } from "./client";
import { apiServeur, type Api } from "./serveur";
export type { Api } from "./serveur";
export type { ApiAutonome, EtatAutonome, BibliothequePlex, ResultatActualisation } from "./autonome";
export { autonome, installerAutonome, statutPlex, signalerStatutPlex, STATUT_PLEX_EVENT } from "./autonome";

/**
 * Point d'entrée unique de l'API. Par défaut : moteur « serveur » (Sérialis PC).
 * L'entrée « autonome » (main-autonome.tsx) remplace les méthodes UNE FOIS, avant d'afficher quoi que ce soit ;
 * l'utilisateur ne change jamais de moteur en cours d'exécution.
 */
export const api: Api = { ...apiServeur };
export function installerMoteur(moteur: Api) { Object.assign(api, moteur); }
