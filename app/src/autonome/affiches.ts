// Affiches Plex de la version autonome. Plex exige le jeton : il ne passe JAMAIS dans une adresse. Chaque affiche est lue par
// fetch avec l'en-tête X-Plex-Token, gardée dans le Cache Storage (taille bornée, plus anciennes retirées d'abord), puis servie
// en blob: URL. lecture.ts écrit les affiches Plex sous la forme « plex-affiche:/library/... » ; un observateur remplace ces
// adresses dans les <img> (aucun écran n'a à changer). Hors de la maison, seules les affiches déjà en cache s'affichent.
import { identifiantClient } from "./connexion-plex";
import { lireJeton } from "./coffre-jeton";
import { ouvrirBase } from "./stockage-indexeddb";

export const PREFIXE_AFFICHE = "plex-affiche:";
const CACHE = "serialis-affiches-v1", MAX_ENTREES = 600, MAX_OCTETS = 2_000_000, PARALLELE = 4, DELAI_MS = 8000, MAX_BLOBS = 300;
/** Chemins Plex acceptés : jamais d'adresse libre, de requête ni de remontée de dossier. */
export const cheminAfficheValide = (c: string) => /^\/(library\/(metadata|collections)\/[0-9]+\/(thumb|art|poster)(\/[0-9]+)?|photo\/:\/[A-Za-z0-9/_-]{1,80})$/.test(c);

const cleCache = (chemin: string) => new Request("https://affiches.invalide/" + encodeURIComponent(chemin));
const blobs = new Map<string, string>(); // chemin -> blob: URL, du plus ancien au plus récent
const echecs = new Map<string, number>(); // chemin -> instant du dernier échec (nouvel essai après 2 min)
const enAttente: (() => void)[] = []; let actifs = 0;

function limiter<T>(tache: () => Promise<T>): Promise<T> {
  return new Promise((ok, ko) => {
    const lancer = () => { actifs++; tache().then(ok, ko).finally(() => { actifs--; enAttente.shift()?.(); }); };
    actifs < PARALLELE ? lancer() : enAttente.push(lancer);
  });
}

async function elaguer(c: Cache) {
  const cles = await c.keys();
  for (const k of cles.slice(0, Math.max(0, cles.length - MAX_ENTREES))) await c.delete(k);
}

async function lireReseau(chemin: string): Promise<Blob | null> {
  const db = await ouvrirBase(), srv = await lireJeton(db);
  if (!srv) return null;
  const c = new AbortController(), t = setTimeout(() => c.abort(), DELAI_MS);
  try {
    const r = await fetch(srv.url.replace(/\/+$/, "") + chemin, { headers: { "X-Plex-Token": srv.jeton, "X-Plex-Client-Identifier": await identifiantClient(db), "X-Plex-Product": "Serialis" }, signal: c.signal, credentials: "omit", redirect: "error" });
    if (!r.ok || !/^image\//.test(r.headers.get("content-type") ?? "")) return null;
    const b = await r.blob();
    return b.size > 0 && b.size <= MAX_OCTETS ? b : null;
  } catch { return null; } finally { clearTimeout(t); }
}

/** Blob URL de l'affiche, ou null (hors de la maison et pas en cache, refus, trop grosse). */
export async function urlAffiche(chemin: string): Promise<string | null> {
  if (!cheminAfficheValide(chemin)) return null;
  const connue = blobs.get(chemin);
  if (connue) { blobs.delete(chemin); blobs.set(chemin, connue); return connue; }
  const rate = echecs.get(chemin);
  if (rate && Date.now() - rate < 120_000) return null;
  return limiter(async () => {
    let blob: Blob | null = null;
    let cache: Cache | null = null;
    try { cache = await caches.open(CACHE); const r = await cache.match(cleCache(chemin)); if (r) blob = await r.blob(); } catch { /* cache indisponible : lecture directe */ }
    if (!blob) {
      blob = await lireReseau(chemin);
      if (blob && cache) { try { await cache.put(cleCache(chemin), new Response(blob, { headers: { "content-type": blob.type } })); await elaguer(cache); } catch { /* quota atteint : affiche non gardée */ } }
    }
    if (!blob) { echecs.set(chemin, Date.now()); return null; }
    echecs.delete(chemin);
    const u = URL.createObjectURL(blob);
    blobs.set(chemin, u);
    if (blobs.size > MAX_BLOBS) { const [vieux, v] = blobs.entries().next().value as [string, string]; blobs.delete(vieux); setTimeout(() => URL.revokeObjectURL(v), 60_000); }
    return u;
  });
}

/** Efface les affiches gardées (déconnexion de Plex, restauration d'une sauvegarde). */
export async function viderAffiches() {
  for (const u of blobs.values()) URL.revokeObjectURL(u);
  blobs.clear(); echecs.clear();
  try { await caches.delete(CACHE); } catch { /* rien à effacer */ }
}

function traiter(img: HTMLImageElement) {
  const src = img.getAttribute("src") ?? "";
  if (!src.startsWith(PREFIXE_AFFICHE)) return;
  const chemin = src.slice(PREFIXE_AFFICHE.length);
  img.removeAttribute("src"); // aucune requête vers une adresse inconnue du navigateur
  img.dataset.affiche = chemin;
  void urlAffiche(chemin).then((u) => { if (u && img.dataset.affiche === chemin) img.src = u; });
}

/** Lance l'observateur sur la page (une seule fois). */
export function demarrerAffiches() {
  if (typeof document === "undefined") return;
  const balayer = (n: Node) => {
    if (n instanceof HTMLImageElement) traiter(n);
    else if (n instanceof Element) n.querySelectorAll<HTMLImageElement>(`img[src^="${PREFIXE_AFFICHE}"]`).forEach(traiter);
  };
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === "attributes") balayer(m.target); else m.addedNodes.forEach(balayer); } })
    .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] });
  balayer(document.body);
}
