import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import MiseAJourModale from "./MiseAJourModale";

// Service worker (coquille de l'appli hors ligne) : seulement en production et en contexte sécurisé (HTTPS ou localhost).
if ("serviceWorker" in navigator && window.isSecureContext && import.meta.env.PROD) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => { /* PWA facultative */ }); });
}

// Au démarrage, la recherche d'une session précédente est effacée (Audit, Bibliothèque) ; les filtres choisis restent.
try {
  for (const k of ["psp.audit.filters", "psp.library.filters"]) {
    const v = JSON.parse(localStorage.getItem(k) ?? "null");
    if (v && typeof v === "object" && v.q) localStorage.setItem(k, JSON.stringify({ ...v, q: "" }));
  }
} catch { /* stockage indisponible ou illisible : rien à nettoyer */ }

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <MiseAJourModale />
  </StrictMode>,
);
