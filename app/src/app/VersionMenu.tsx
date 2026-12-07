import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { mode } from "../shared/mode";
import { verifierMiseAJour } from "../autonome/pwa";
import { versionPubliee } from "./versionServeur";

type Etat = "repos" | "en-cours" | "a-jour" | "hors-ligne" | "echec" | "nouvelle";
const MESSAGES: Partial<Record<Etat, string>> = { "a-jour": "Vous avez la dernière version.", "hors-ligne": "Hors ligne, réessayez plus tard.", echec: "Impossible de vérifier.", nouvelle: "Une nouvelle version est disponible." };

/** Version serveur : compare /version.json à la version chargée. */
async function verifierServeur(): Promise<Etat> {
  if (!navigator.onLine) return "hors-ligne";
  const v = await versionPubliee();
  return v === null ? "echec" : v === __SERIALIS_VERSION__ ? "a-jour" : "nouvelle";
}

/** Pied du menu : numéro de version et bouton « Vérifier les mises à jour ». */
export default function VersionMenu() {
  const [etat, setEtat] = useState<Etat>("repos");
  const verifier = async () => {
    setEtat("en-cours");
    setEtat(mode.autonome ? await verifierMiseAJour().then((r) => (r === "nouvelle" || r === "a-jour" ? r : "hors-ligne")) : await verifierServeur());
  };
  const recharger = async () => {
    try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch { /* sans importance */ }
    window.location.reload();
  };
  return (
    <div className="mt-auto flex flex-col gap-1 border-t border-zinc-800/60 px-2 pt-2 text-xs text-zinc-400">
      <span>Sérialis {__SERIALIS_VERSION__}</span>
      <button type="button" onClick={verifier} disabled={etat === "en-cours"} className="inline-flex min-h-11 items-center gap-2 self-start rounded-full px-3 text-zinc-300 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] disabled:opacity-60">
        <RefreshCw className={etat === "en-cours" ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} aria-hidden="true" />Vérifier les mises à jour
      </button>
      <p role="status" className="min-h-4 text-zinc-300">{MESSAGES[etat] ?? ""}</p>
      {etat === "nouvelle" && !mode.autonome && <button type="button" onClick={recharger} className="inline-flex min-h-11 items-center gap-2 self-start rounded-full bg-[#F27D26]/15 px-4 font-bold text-[#F27D26] hover:bg-[#F27D26]/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">Recharger</button>}
    </div>
  );
}
