import { useEffect, useRef, useState } from "react";
import { mode } from "../shared/mode";
import { versionPubliee } from "./versionServeur";

const PERIODE_MS = 30 * 60000, MIN_MS = 15000;
const cle = (v: string) => `psp.maj.plustard.${v}`;
const reporte = (v: string) => { try { return sessionStorage.getItem(cle(v)) === "1"; } catch { return false; } };

/** Fenêtre « Mise à jour disponible » (version serveur seulement) : au démarrage, au retour dans l'appli et toutes les 30 min. */
export default function MiseAJourModale() {
  const actif = !mode.autonome && !import.meta.env.DEV;
  const [nouvelle, setNouvelle] = useState<string | null>(null);
  const dernier = useRef(0);
  const principal = useRef<HTMLButtonElement>(null);
  const plusTard = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!actif) return;
    let fini = false;
    const verifier = async () => {
      if (document.hidden || Date.now() - dernier.current < MIN_MS) return;
      dernier.current = Date.now();
      const v = await versionPubliee();
      if (!fini && v && v !== __SERIALIS_VERSION__ && !reporte(v)) setNouvelle(v);
    };
    void verifier();
    const t = setInterval(verifier, PERIODE_MS);
    const vis = () => { if (!document.hidden) void verifier(); };
    document.addEventListener("visibilitychange", vis);
    return () => { fini = true; clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [actif]);
  useEffect(() => { if (nouvelle) principal.current?.focus(); }, [nouvelle]);
  if (!actif || !nouvelle) return null;
  const fermer = () => { try { sessionStorage.setItem(cle(nouvelle), "1"); } catch { /* sans importance */ } setNouvelle(null); };
  const maj = async () => {
    try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch { /* sans importance */ }
    window.location.reload();
  };
  const touche = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); fermer(); }
    else if (e.key === "Tab") {
      const [a, b] = [plusTard.current, principal.current];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b?.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a?.focus(); }
    }
  };
  const bt = "inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F27D26]";
  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-4 sm:items-center" onKeyDown={touche}>
      <div role="dialog" aria-modal="true" aria-labelledby="maj-titre" aria-describedby="maj-texte" className="w-full max-w-sm rounded-3xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl shadow-black">
        <h2 id="maj-titre" className="text-base font-bold text-zinc-100">Mise à jour disponible</h2>
        <p id="maj-texte" className="mt-2 text-sm text-zinc-300">Sérialis {__SERIALIS_VERSION__} → {nouvelle} est prêt.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button ref={plusTard} type="button" onClick={fermer} className={`${bt} text-zinc-300 hover:text-[#F27D26]`}>Plus tard</button>
          <button ref={principal} type="button" onClick={maj} className={`${bt} bg-[#F27D26] text-zinc-950 hover:bg-[#F27D26]/90`}>Mettre à jour</button>
        </div>
      </div>
    </div>
  );
}
