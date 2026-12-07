// PWA autonome : enregistrement du service worker, mise à jour sur demande, stockage persistant.
// Le service worker du PC (public/sw.js) n'est jamais enregistré ici : le build autonome écrit le sien.

type Ecouteur = (attente: ServiceWorker | null) => void;
let attente: ServiceWorker | null = null;
let enregistrement: ServiceWorkerRegistration | null = null;
/** Événement qui rouvre le bandeau « Nouvelle version » même s'il avait été fermé. */
export const RAPPEL_MAJ_EVENT = "psp:rappel-maj";
const ecouteurs = new Set<Ecouteur>();
const signaler = (w: ServiceWorker | null) => { attente = w; ecouteurs.forEach((f) => f(w)); };

/** Abonnement au « nouveau service worker en attente » (appelé tout de suite si déjà là). */
export function surMiseAJour(f: Ecouteur): () => void {
  ecouteurs.add(f); f(attente);
  return () => { ecouteurs.delete(f); };
}

/** Active la nouvelle version (message au worker en attente) ; la page se recharge au changement de contrôleur. */
export function appliquerMiseAJour(): void {
  attente?.postMessage({ type: "SKIP_WAITING" });
}

/** Enregistre le service worker (contexte sécurisé seulement ; absent en développement). */
export function demarrerPwa(): void {
  if (!("serviceWorker" in navigator) || import.meta.env.DEV) return;
  const surveiller = (reg: ServiceWorkerRegistration) => {
    enregistrement = reg;
    if (reg.waiting && navigator.serviceWorker.controller) signaler(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) signaler(w); });
    });
    const verifier = () => { if (!document.hidden) reg.update().catch(() => { /* hors ligne */ }); };
    document.addEventListener("visibilitychange", verifier);
    setInterval(verifier, 30 * 60000);
  };
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").then(surveiller).catch(() => { /* non bloquant */ });
  });
  let recharge = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!attente || recharge) return; // premier contrôle d'une page neuve : pas de rechargement
    recharge = true; window.location.reload();
  });
}

/** Vérifie tout de suite s'il existe une nouvelle version (bouton du menu). */
export async function verifierMiseAJour(): Promise<"nouvelle" | "a-jour" | "hors-ligne"> {
  const reg = enregistrement;
  if (!reg || !navigator.onLine) return attente ? "nouvelle" : "hors-ligne";
  try { await reg.update(); } catch { return attente ? "nouvelle" : "hors-ligne"; }
  const w = reg.installing;
  if (w) await new Promise<void>((ok) => {
    const fin = () => { if (w.state === "installed" || w.state === "redundant" || w.state === "activated") { w.removeEventListener("statechange", fin); ok(); } };
    w.addEventListener("statechange", fin); fin(); setTimeout(ok, 15000);
  });
  if (reg.waiting && navigator.serviceWorker.controller) signaler(reg.waiting);
  if (!attente) return "a-jour";
  window.dispatchEvent(new Event(RAPPEL_MAJ_EVENT));
  return "nouvelle";
}

/** Demande au navigateur de protéger le stockage ; renvoie l'état obtenu (null si non pris en charge). */
export async function demanderPersistance(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch { return null; }
}

/** État actuel sans rien demander. */
export async function stockageProtege(): Promise<boolean | null> {
  try { return navigator.storage?.persisted ? await navigator.storage.persisted() : null; } catch { return null; }
}
