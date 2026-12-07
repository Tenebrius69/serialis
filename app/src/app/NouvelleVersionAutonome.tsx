import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { RAPPEL_MAJ_EVENT, appliquerMiseAJour, surMiseAJour } from "../autonome/pwa";

/** Bandeau « Nouvelle version disponible » de la version autonome : le nouveau service worker attend ; le rechargement n'a lieu qu'à la demande (les données sont dans IndexedDB, rien n'est perdu). */
export default function NouvelleVersionAutonome() {
  const [dispo, setDispo] = useState(false);
  const [ignoree, setIgnoree] = useState(false);
  useEffect(() => surMiseAJour((w) => setDispo(!!w)), []);
  useEffect(() => { const f = () => setIgnoree(false); window.addEventListener(RAPPEL_MAJ_EVENT, f); return () => window.removeEventListener(RAPPEL_MAJ_EVENT, f); }, []);
  if (!dispo || ignoree) return null;
  return (
    <div role="status" className="fixed inset-x-3 z-[60] mx-auto flex max-w-md items-center gap-2 rounded-3xl bg-zinc-800 py-1.5 pl-4 pr-1.5 text-xs shadow-2xl shadow-black" style={{ bottom: "calc(var(--psp-bar) + 12px)" }}>
      <span className="min-w-0 flex-1 text-zinc-100">Nouvelle version de Sérialis disponible.</span>
      <button type="button" onClick={appliquerMiseAJour} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#F27D26]/15 px-4 font-bold text-[#F27D26] hover:bg-[#F27D26]/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F27D26]"><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Recharger</button>
      <button type="button" aria-label="Plus tard" title="Plus tard" onClick={() => setIgnoree(true)} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]"><X className="h-4 w-4" /></button>
    </div>
  );
}
