// Fonctions propres à la version autonome (PWA) : état, synchronisation, choix des bibliothèques.
// Le moteur autonome (src/autonome/moteur.ts) les installe au démarrage ; sur Sérialis PC elles ne servent pas.

export interface BibliothequePlex { key: string; title: string; suivie: boolean }
export interface EtatAutonome {
  /** Un serveur Plex est connecté (jeton gardé dans le coffre). */
  connecte: boolean; serveur: string | null;
  /** Première connexion : les bibliothèques de séries n'ont pas encore été choisies. */
  bibliothequesAChoisir: boolean;
  /** Dernière synchronisation terminée (ISO), null si jamais. */
  derniereSynchro: string | null;
  /** Les données ont plus de 6 heures (ou n'existent pas) : synchronisation à lancer à l'ouverture. */
  perimee: boolean;
  /** Une synchronisation interrompue peut reprendre. */
  reprise: boolean;
}
export interface ResultatActualisation { statut: "termine" | "annule" | "plex_injoignable" | "non_connecte" | "a_choisir"; ajoutees: number; modifiees: number; retirees: number; echecs: number }

export interface ApiAutonome {
  etat(): Promise<EtatAutonome>;
  /** Bibliothèques de séries du serveur Plex connecté, avec ce qui est déjà suivi (Plex doit répondre). */
  bibliothequesPlex(): Promise<BibliothequePlex[]>;
  /** Enregistre le choix (au moins une bibliothèque) : à la première connexion, jamais toutes d'office. */
  choisirBibliotheques(cles: string[]): Promise<void>;
  /** Lance la synchronisation (barre de chargement partagée). `force` ignore l'âge des données. */
  actualiser(opt?: { force?: boolean }): Promise<ResultatActualisation>;
  /** Synchronisation à l'ouverture si les données ont plus de 6 heures ; sans effet sinon. */
  actualiserSiPerimee(): Promise<ResultatActualisation | null>;
  annulerActualisation(): void;
  /** Sauvegarde JSON de toutes les données (jamais le jeton Plex). */
  exporterSauvegarde(): Promise<string>;
  /** Remplace les données par celles d'une sauvegarde (le texte est validé ; erreur lisible sinon). */
  importerSauvegarde(texte: string): Promise<void>;
}

/** Plex n'a pas répondu à la dernière synchronisation (hors de la maison) : seules les dates ont été mises à jour. */
export const STATUT_PLEX_EVENT = "psp:statut-plex";
export const statutPlex = { injoignable: false };
export function signalerStatutPlex(injoignable: boolean) {
  if (statutPlex.injoignable === injoignable) return;
  statutPlex.injoignable = injoignable;
  try { window.dispatchEvent(new Event(STATUT_PLEX_EVENT)); } catch { /* hors navigateur */ }
}

const absent = () => Promise.reject(new Error("Fonction réservée à la version autonome"));
/** Remplie par le moteur autonome au démarrage ; sur Sérialis PC, chaque appel refuse. */
export const autonome: ApiAutonome = {
  etat: absent, bibliothequesPlex: absent, choisirBibliotheques: absent, actualiser: absent, actualiserSiPerimee: absent, annulerActualisation: () => {},
  exporterSauvegarde: absent, importerSauvegarde: absent,
};
export function installerAutonome(a: ApiAutonome) { Object.assign(autonome, a); }
