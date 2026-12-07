// Moteur « serveur » : l'API HTTP de Sérialis PC (fetch /api). C'est le moteur par défaut.
import { apiBibliotheque } from "./bibliotheque";
import { apiPlanning } from "./planning";
import { apiAudit } from "./audit";
import { apiPlex } from "./plex";
import { apiReglages } from "./reglages";

export const apiServeur = { ...apiBibliotheque, ...apiPlanning, ...apiAudit, ...apiPlex, ...apiReglages };
export type Api = typeof apiServeur;
