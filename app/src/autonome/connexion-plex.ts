// Connexion Plex depuis le navigateur (PWA autonome) : PIN plex.tv, découverte des serveurs, choix de l'adresse.
// Le jeton du COMPTE sert uniquement à lister les serveurs puis est jeté (jamais écrit nulle part, jamais exporté) ;
// seul le jeton du SERVEUR est gardé, chiffré (coffre-jeton.ts). Aucun jeton dans les adresses ni les journaux :
// les jetons ne circulent que dans l'en-tête X-Plex-Token. Le mot de passe se tape chez Plex, jamais ici.
import { analyserPin, adressesCandidates, cheminPin, filtrerServeurs, jetonDuPin, urlAutorisationPlex, type Ecartee, type RessourcePlex } from "../../core/plex-connexion";
import { ErreurSource } from "../../core/sources/erreur";
import { garderJeton, type InfoServeur } from "./coffre-jeton";

export type Fetch = typeof fetch;
const PRODUIT = "Serialis", DELAI_ESSAI_MS = 3000, ESSAIS_MAX = 6;

const idAlea = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Identifiant de ce navigateur auprès de Plex : créé à la première ouverture, gardé dans `settings`. */
export async function identifiantClient(db: IDBDatabase): Promise<string> {
  const lu = await new Promise<any>((ok, ko) => { const r = db.transaction("settings").objectStore("settings").get("plex_client_id"); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  if (typeof lu?.value === "string" && lu.value) return lu.value;
  const value = "serialis-" + idAlea();
  await new Promise<void>((ok, ko) => { const tx = db.transaction("settings", "readwrite"); tx.objectStore("settings").put({ key: "plex_client_id", value }); tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); });
  return value;
}

const enTetes = (clientId: string, jeton?: string): Record<string, string> =>
  ({ Accept: "application/json", "X-Plex-Client-Identifier": clientId, "X-Plex-Product": PRODUIT, ...(jeton ? { "X-Plex-Token": jeton } : {}) });

async function avecDelai(f: Fetch, url: string, init: RequestInit, ms: number): Promise<Response> {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await f(url, { ...init, signal: c.signal, redirect: "error" }); } finally { clearTimeout(t); }
}
const json = async (r: Response) => { try { return await r.json(); } catch { return null; } };

/** Crée un PIN « strong » ; `authUrl` est à ouvrir dans un nouvel onglet (ne contient que le code du PIN). */
export async function creerPin(f: Fetch, clientId: string): Promise<{ id: number; code: string; authUrl: string }> {
  const r = await avecDelai(f, `https://plex.tv/api/v2/${cheminPin(true)}`, { method: "POST", headers: enTetes(clientId) }, 8000);
  if (!r.ok) throw new ErreurSource(r.status, "plex.tv a refusé la demande de connexion");
  const p = analyserPin(await json(r));
  return { ...p, authUrl: urlAutorisationPlex(clientId, p.code, PRODUIT) };
}

/** Attend l'autorisation du PIN ; renvoie le jeton du compte (à jeter après la découverte). */
export async function attendrePin(f: Fetch, clientId: string, id: number, opt: { delaiMs?: number; essais?: number; attendre?: (ms: number) => Promise<void> } = {}): Promise<string> {
  const delai = opt.delaiMs ?? 2000, essais = opt.essais ?? 150, pause = opt.attendre ?? ((ms) => new Promise((ok) => setTimeout(ok, ms)));
  for (let i = 0; i < essais; i++) {
    const r = await avecDelai(f, `https://plex.tv/api/v2/pins/${encodeURIComponent(String(id))}`, { headers: enTetes(clientId) }, 8000);
    if (r.status === 404) throw new ErreurSource(410, "Le code de connexion a expiré");
    const jeton = r.ok ? jetonDuPin(await json(r)) : null;
    if (jeton) return jeton;
    await pause(delai);
  }
  throw new ErreurSource(408, "Autorisation Plex non reçue à temps");
}

/** Une seule vérification du PIN (l'écran interroge à son rythme) : jeton du compte si autorisé, sinon null ; 410 si expiré. */
export async function verifierPin(f: Fetch, clientId: string, id: number): Promise<string | null> {
  const r = await avecDelai(f, `https://plex.tv/api/v2/pins/${encodeURIComponent(String(id))}`, { headers: enTetes(clientId) }, 8000);
  if (r.status === 404) throw new ErreurSource(410, "Le code de connexion a expiré");
  return r.ok ? jetonDuPin(await json(r)) : null;
}

/** Nom du compte Plex (jeton en en-tête), pour l'affichage seulement. */
export async function utilisateurPlex(f: Fetch, clientId: string, jetonCompte: string): Promise<{ username?: string; title?: string }> {
  const r = await avecDelai(f, "https://plex.tv/api/v2/user", { headers: enTetes(clientId, jetonCompte) }, 8000);
  const u = r.ok ? await json(r) : null;
  return { username: typeof u?.username === "string" ? u.username : undefined, title: typeof u?.title === "string" ? u.title : undefined };
}

/** Serveurs du compte (jeton en en-tête). */
export async function decouvrirServeurs(f: Fetch, clientId: string, jetonCompte: string): Promise<RessourcePlex[]> {
  const r = await avecDelai(f, "https://plex.tv/api/v2/resources?includeHttps=1", { headers: enTetes(clientId, jetonCompte) }, 10000);
  if (!r.ok) throw new ErreurSource(r.status, "plex.tv n'a pas donné la liste des serveurs");
  return filtrerServeurs(await json(r));
}

/** Essai rapide d'une adresse : /identity SANS jeton, machineIdentifier vérifié, puis seulement le jeton du serveur. */
async function essayer(f: Fetch, clientId: string, url: string, machineId: string, jetonServeur: string, delai: number): Promise<boolean> {
  try {
    const base = url.replace(/\/+$/, "");
    const i = await avecDelai(f, `${base}/identity`, { headers: { Accept: "application/json", "X-Plex-Client-Identifier": clientId } }, delai);
    if (!i.ok || (await json(i))?.MediaContainer?.machineIdentifier !== machineId) return false;
    return (await avecDelai(f, `${base}/`, { headers: enTetes(clientId, jetonServeur) }, delai)).ok;
  } catch { return false; }
}

/**
 * Choisit l'adresse du serveur : connexions locales en https (plex.direct) seulement, la première qui répond
 * avec le bon machineIdentifier. Les autres sont écartées avec la raison (http : contenu mixte ; distant / relais : maison seulement).
 */
export async function choisirAdresse(f: Fetch, clientId: string, serveur: RessourcePlex, opt: { delaiMs?: number } = {}): Promise<{ url: string; ecartees: Ecartee[] }> {
  const jeton = serveur.accessToken;
  if (!jeton) throw new ErreurSource(424, "Plex n'a pas donné d'accès à ce serveur");
  const { retenues, ecartees } = adressesCandidates(serveur.connections, { seulementLocalHttps: true });
  if (!retenues.length) throw new ErreurSource(424, "Aucune adresse locale en https pour ce serveur : activez les connexions sécurisées dans Plex (Réseau). " + ecartees.map((e) => e.raison).join(" ; "));
  for (const u of retenues.slice(0, ESSAIS_MAX)) if (await essayer(f, clientId, u, serveur.clientIdentifier, jeton, opt.delaiMs ?? DELAI_ESSAI_MS)) return { url: u.replace(/\/+$/, ""), ecartees };
  throw new ErreurSource(424, "Serveur Plex injoignable : le téléphone est-il sur le Wi-Fi de la maison ?");
}

/** Enchaînement complet une fois le jeton du compte obtenu : découverte, choix, jeton du serveur chiffré. Le jeton du compte n'est pas gardé. */
export async function connecter(f: Fetch, db: IDBDatabase, jetonCompte: string, choisi?: string): Promise<{ serveur: InfoServeur } | { choix: { id: string; nom: string }[] }> {
  const clientId = await identifiantClient(db), tous = await decouvrirServeurs(f, clientId, jetonCompte);
  if (!tous.length) throw new ErreurSource(404, "Aucun serveur Plex trouvé sur ce compte");
  const cible = choisi ? tous.find((r) => r.clientIdentifier === choisi) : tous.length === 1 ? tous[0] : undefined;
  if (choisi && !cible) throw new ErreurSource(404, "Serveur introuvable sur ce compte");
  if (!cible) return { choix: tous.map((r) => ({ id: r.clientIdentifier, nom: String(r.name || "Serveur Plex").slice(0, 80) })) };
  const { url } = await choisirAdresse(f, clientId, cible);
  const info = { machineId: cible.clientIdentifier, url, nom: String(cible.name || "Serveur Plex").slice(0, 80) };
  await garderJeton(db, cible.accessToken as string, info);
  return { serveur: info };
}
