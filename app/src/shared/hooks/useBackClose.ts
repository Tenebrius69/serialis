import { useEffect, useRef } from "react";

/* Bouton retour (Android) : un panneau ouvert ajoute une entrée d'historique ; « retour » la retire et ferme le panneau du dessus.
   Si le panneau se ferme autrement (bouton, Échap), l'entrée est retirée, sauf si la page a changé entre-temps. */
const pileRetour: { close: () => void }[] = [];
let retourIgnore = 0;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (retourIgnore > 0) { retourIgnore--; return; }
    const haut = pileRetour.pop();
    if (haut) haut.close();
  });
}
export function useBackClose(onClose: () => void, actif = true) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!actif) return;
    const e = { close: () => ref.current() };
    const h0 = location.hash;
    try { history.pushState({ psp: 1 }, "", location.href); } catch { return; }
    pileRetour.push(e);
    return () => {
      const i = pileRetour.indexOf(e);
      if (i < 0) return;
      pileRetour.splice(i, 1);
      if (i === pileRetour.length && location.hash === h0) { retourIgnore++; history.back(); }
    };
  }, [actif]);
}
