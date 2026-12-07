import { useEffect, useState } from "react";
import { ACTIVITE_EVENT, activitesEnCours } from "../shared/api";

const DELAI = 400, MINI = 900; // rien pour un travail bref ; une fois affichée, la barre reste lisible un instant

/** Barre de chargement commune : fin trait orange en haut de l'écran et étiquette du travail en cours. */
export default function Activite() {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    let montre = 0, minuterie = 0;
    const maj = () => {
      window.clearTimeout(minuterie);
      const l = activitesEnCours();
      if (l.length) {
        const plus = l.length > 1 ? ` (+${l.length - 1})` : "";
        const texte = l[l.length - 1].label + plus;
        const attente = Math.max(0, DELAI - (Date.now() - Math.min(...l.map((a) => a.t))));
        minuterie = window.setTimeout(() => { if (!montre) montre = Date.now(); setLabel(texte); }, montre ? 0 : attente);
      } else if (montre) {
        minuterie = window.setTimeout(() => { montre = 0; setLabel(null); }, Math.max(0, MINI - (Date.now() - montre)));
      }
    };
    window.addEventListener(ACTIVITE_EVENT, maj);
    return () => { window.removeEventListener(ACTIVITE_EVENT, maj); window.clearTimeout(minuterie); };
  }, []);
  return (
    <>
      <div role="status" aria-live="polite" className="sr-only">{label ?? ""}</div>
      {label && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[95]" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
          <div className="relative h-[3px] overflow-hidden bg-[#F27D26]/20"><div className="psp-activite absolute inset-y-0 w-1/3 bg-[#F27D26]" /></div>
          <div className="mt-[60px] flex justify-center px-4">
            <span className="flex max-w-full items-center gap-2 truncate rounded-full bg-zinc-800/95 px-3 py-1 text-xs text-zinc-100 shadow-lg shadow-black/50">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#F27D26] motion-safe:animate-pulse" />{label}
            </span>
          </div>
        </div>
      )}
    </>
  );
}
