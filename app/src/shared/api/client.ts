// Client unique de l'API du serveur : fetch typé + erreurs JSON { error }.

export class ApiError extends Error { retryAfter?: number; status?: number }

export const AUTH_EVENT = "psp-auth-required";
let authEmis = false;
/** Réarme l'émission de l'événement (après une connexion réussie ou un état « connecté »). */
export const rearmerAuth = () => { authEmis = false; };

// ---------- Activité en cours (barre de chargement commune) ----------
export const ACTIVITE_EVENT = "psp-activite";
/** Travaux longs : la barre dit lequel est en cours. Les lectures ordinaires gardent leur propre « Chargement ». */
const LONGS: [RegExp, string][] = [
  [/^POST \/api\/plex\/scan\//, "Scan demandé à Plex…"],
  [/^POST \/api\/sync\/plex\/incremental/, "Mise à jour depuis Plex…"],
  [/^POST \/api\/sync\/streams/, "Lecture des pistes audio et sous-titres…"],
  [/^POST \/api\/sync\//, "Synchronisation des dates…"],
  [/^POST \/api\/library\/sync\//, "Mise à jour de la série…"],
  [/^POST \/api\/library\/[^/]+\/sync-plex/, "Mise à jour de la série depuis Plex…"],
  [/^POST \/api\/library\/identification\/relink/, "Identification des séries…"],
  [/^POST \/api\/library\/identification\/types/, "Vérification des types…"],
  [/^GET \/api\/library\/audit(\?|\/\d)/, "Audit en cours…"],
  [/^POST \/api\/library$/, "Ajout de la série…"],
  [/^(POST|DELETE) \/api\/library/, "Mise à jour de la bibliothèque…"],
  [/^POST \/api\/plex\/connect/, "Recherche de votre serveur Plex…"],
  [/^POST \/api\/watch\/start/, "Préparation de la vidéo…"],
  [/^GET \/api\/watch\/serie\//, "Lecture des épisodes dans Plex…"],
  [/^GET \/api\/plex\/sections\/\d+\/items/, "Lecture de la bibliothèque Plex…"],
  [/^POST \/api\/ai\/chat/, "Réflexion de l'IA…"],
];
const activites = new Map<number, { label: string; t: number }>();
let numeroActivite = 0;
export const activitesEnCours = () => [...activites.values()];
const signaler = () => window.dispatchEvent(new Event(ACTIVITE_EVENT));
/** Garde la barre de chargement affichée pendant tout un travail fait de plusieurs appels. */
export async function enActivite<T>(label: string, travail: (majLabel: (l: string) => void) => Promise<T>): Promise<T> {
  const n = ++numeroActivite;
  activites.set(n, { label, t: Date.now() }); signaler();
  /** Change l'étiquette affichée (progression d'un travail long). */
  const majLabel = (l: string) => { const a = activites.get(n); if (a && a.label !== l) { a.label = l; signaler(); } };
  try { return await travail(majLabel); } finally { activites.delete(n); signaler(); }
}

async function call<T>(method: string, url: string, body?: unknown, entetes?: Record<string, string>): Promise<T> {
  const long = LONGS.find(([r]) => r.test(`${method} ${url}`));
  if (!long) return appel<T>(method, url, body, entetes);
  const n = ++numeroActivite;
  activites.set(n, { label: long[1], t: Date.now() }); signaler();
  try { return await appel<T>(method, url, body, entetes); } finally { activites.delete(n); signaler(); }
}

async function appel<T>(method: string, url: string, body?: unknown, entetes?: Record<string, string>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? entetes : { "Content-Type": "application/json", ...entetes },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Serveur injoignable");
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* réponse non JSON */ }
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith("/api/auth/") && !authEmis) { authEmis = true; window.dispatchEvent(new Event(AUTH_EVENT)); }
    const e = new ApiError(data?.error || data?.message || `Erreur ${res.status}`);
    e.status = res.status;
    if (Number(data?.retryAfter) > 0) e.retryAfter = Number(data.retryAfter);
    throw e;
  }
  return data as T;
}
export const get = <T,>(u: string, h?: Record<string, string>) => call<T>("GET", u, undefined, h);
export const post = <T,>(u: string, b: unknown = {}) => call<T>("POST", u, b);
export const del = <T,>(u: string, b?: unknown) => call<T>("DELETE", u, b);
export const qs = (o: Record<string, string | number | undefined | boolean>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
