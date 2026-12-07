// Connexion Plex : logique pure partagée (serveur PC et PWA). Aucun réseau, aucun jeton dans les journaux.
import { ErreurSource } from "./sources/erreur";

export interface Connexion { uri: string; local?: boolean; relay?: boolean; protocol?: string }
export interface RessourcePlex { name: string; clientIdentifier: string; owned?: boolean; accessToken?: string; provides?: string; connections?: Connexion[] }
export interface Ecartee { uri: string; raison: string }

/** Adresse de la fenêtre officielle de Plex (code long, « strong »). Ne contient que le code du PIN, jamais un jeton. */
export function urlAutorisationPlex(clientId: string, code: string, produit = "Serialis"): string {
  return `https://app.plex.tv/auth#?${new URLSearchParams({ clientID: clientId, code, "context[device][product]": produit })}`;
}
/** Chemin plex.tv pour créer un PIN. */
export const cheminPin = (strong: boolean) => (strong ? "pins?strong=true" : "pins");

/** Contrôle la réponse de création d'un PIN. */
export function analyserPin(p: any): { id: number; code: string } {
  if (!p?.id || typeof p.code !== "string") throw new ErreurSource(502, "plex.tv n'a pas donné de code");
  return { id: p.id, code: p.code };
}
/** Le PIN est-il autorisé ? Renvoie le jeton du compte, sinon null (pas encore). */
export function jetonDuPin(p: any): string | null {
  return typeof p?.authToken === "string" && p.authToken ? p.authToken : null;
}

/** Ne garde que les serveurs de la liste des ressources du compte. */
export function filtrerServeurs(liste: unknown): RessourcePlex[] {
  if (!Array.isArray(liste)) throw new ErreurSource(424, "Réponse inattendue de plex.tv");
  return liste.filter((d: any) => typeof d?.clientIdentifier === "string" && String(d.provides || "").split(",").includes("server"));
}

/**
 * Lecture d'un serveur d'ami : LIMITÉE à la bibliothèque (sections, séries, épisodes, affiches).
 * Ne jamais appeler `/status/sessions`, `/accounts` ni aucun point révélant l'activité ou les comptes du propriétaire.
 */
export const CHEMINS_AMI_INTERDITS = ["/status/sessions", "/accounts"] as const;
export const cheminAmiAutorise = (chemin: string): boolean => !CHEMINS_AMI_INTERDITS.some((x) => chemin.toLowerCase().startsWith(x));

/**
 * Lecture vidéo d'un ami (L1) : LISTE BLANCHE. Seuls sont permis les métadonnées d'un épisode (chiffres), la décision, le démarrage et l'arrêt
 * du transcodage universel et les fichiers de la session. Jamais /library/parts, Part.file, scrobble, timeline, téléchargement ni autre chemin.
 */
const BASE_TRANSCODE = "/video/:/transcode/universal/";
const SESSION_FLUX = /^session\/[A-Za-z0-9-]{1,64}\/(?:[A-Za-z0-9_-]{1,40}\/){0,2}[A-Za-z0-9_-]{1,60}\.(?:m3u8|ts|m4s|mp4|aac|vtt)$/;
export function cheminLectureAmiAutorise(chemin: string): boolean {
  if (typeof chemin !== "string" || chemin.length > 2000 || /[\\\u0000-\u001F]|\.\.|%2e|%2f|%5c/i.test(chemin.split("?")[0])) return false;
  const [p, q = ""] = chemin.split("?");
  if (/^\/library\/metadata\/[0-9]{1,12}(?:\/allLeaves)?$/.test(p)) return q === "";
  if (!p.startsWith(BASE_TRANSCODE)) return false;
  const reste = p.slice(BASE_TRANSCODE.length);
  if (reste === "decision" || reste === "start.m3u8" || reste === "stop") return true;
  return q === "" && SESSION_FLUX.test(reste);
}

const ID_STRICT = /^[A-Za-z0-9_-]{1,64}$/;
const CLE_STRICTE = /^[0-9]{1,12}$/;
/** Identifiants validés avant tout usage dans un chemin d'URL (refus de `../`, espaces, caractères spéciaux). */
export const clientIdentifierValide = (v: unknown): v is string => typeof v === "string" && ID_STRICT.test(v);
export const machineIdentifierValide = clientIdentifierValide;
export const ratingKeyValide = (v: unknown): v is string => typeof v === "string" && CLE_STRICTE.test(v);

/** Nettoie un texte reçu d'un serveur tiers : contrôle et bidi retirés, tronqué. Aucune interprétation HTML (à afficher en texte). */
export function nettoyerTexte(v: unknown, max = 200): string {
  if (typeof v !== "string") return "";
  const propre = v.replace(/[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "").trim();
  return propre.length > max ? propre.slice(0, max) : propre;
}

/** Hôte et port d'une URL https, ou null. */
function hotePort(u: string): string | null {
  try { const x = new URL(u); return x.protocol === "https:" ? `${x.hostname.toLowerCase()}:${x.port || "443"}` : null; } catch { return null; }
}
/** Liste blanche (exigence 3) : l'URL fait-elle partie des connexions enregistrées par plex.tv (hôte et port exacts, https) ? */
export function urlDansConnexions(url: string, conns: Connexion[] | undefined): boolean {
  const cible = hotePort(url);
  return !!cible && (conns ?? []).some((c) => typeof c?.uri === "string" && hotePort(c.uri) === cible);
}
/** Liste blanche d'un serveur d'ami : uniquement les connexions plex.tv de CE clientIdentifier. */
export function urlAutoriseePourAmi(url: string, ressources: RessourcePlex[], clientIdentifier: string): boolean {
  if (!clientIdentifierValide(clientIdentifier)) return false;
  const r = ressources.find((x) => x.clientIdentifier === clientIdentifier && x.owned !== true);
  return !!r && urlDansConnexions(url, r.connections);
}

const rang = (c: Connexion) => (c.relay ? 2 : c.local ? 0 : 1);

/**
 * Adresses à essayer, de la meilleure à la moins bonne (locales, distantes, relais).
 * - Serveur PC (défaut) : locales (même en http) ou https ; jamais de http hors du réseau local.
 * - Mode ami (`ami`) : https seulement, local refusé, relais en dernier recours.
 * - PWA (`seulementLocalHttps`) : uniquement les connexions locales en https (plex.direct). Raisons du rejet :
 *   le http en clair est bloqué par le navigateur depuis une page https (contenu mixte) ; les connexions
 *   distantes et relais sont écartées parce que la synchronisation se fait à la maison seulement.
 */
export function adressesCandidates(conns: Connexion[] | undefined, opt: { seulementLocalHttps?: boolean; ami?: boolean } = {}): { retenues: string[]; ecartees: Ecartee[] } {
  const retenues: { uri: string; r: number }[] = [], ecartees: Ecartee[] = [];
  for (const c of conns ?? []) {
    if (typeof c?.uri !== "string") continue;
    const https = c.uri.startsWith("https:");
    if (opt.ami) {
      if (!https) { ecartees.push({ uri: c.uri, raison: "http en clair : refusé pour un serveur d'ami" }); continue; }
      if (c.local) { ecartees.push({ uri: c.uri, raison: "connexion locale : refusée pour un serveur d'ami" }); continue; }
      retenues.push({ uri: c.uri, r: c.relay ? 2 : 1 }); continue;
    }
    if (opt.seulementLocalHttps) {
      if (!https) { ecartees.push({ uri: c.uri, raison: "http en clair : une page https ne peut pas l'appeler (contenu mixte)" }); continue; }
      if (c.relay) { ecartees.push({ uri: c.uri, raison: "relais Plex : écarté, la synchronisation se fait à la maison seulement" }); continue; }
      if (!c.local) { ecartees.push({ uri: c.uri, raison: "connexion distante : écartée, la synchronisation se fait à la maison seulement" }); continue; }
    } else if (!(c.local || https)) continue;
    retenues.push({ uri: c.uri, r: rang(c) });
  }
  retenues.sort((a, b) => a.r - b.r);
  return { retenues: retenues.map((x) => x.uri), ecartees };
}
