import "./demarrage-autonome";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { autonome } from "../shared/api";
import { demarrerAffiches } from "../autonome/affiches";
import { demarrerPwa } from "../autonome/pwa";
import NouvelleVersionAutonome from "./NouvelleVersionAutonome";

// Service worker propre à la PWA (pwa.ts) et bandeau de mise à jour propre (pas celui du PC).

demarrerPwa();
demarrerAffiches();

// Synchronisation à l'ouverture si les données ont plus de 6 heures (ou si une synchronisation interrompue peut reprendre).
// Jamais bloquante : l'affichage lit IndexedDB tout de suite ; la barre de chargement partagée montre l'avancement.
autonome.actualiserSiPerimee().catch(() => { /* Plex injoignable, non connecté ou choix à faire : l'écran Synchronisation l'explique */ });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <NouvelleVersionAutonome />
  </StrictMode>,
);
