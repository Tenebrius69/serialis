// Démarrage de la version autonome : fixe le mode et installe le moteur AVANT que l'application ne soit chargée.
// main-autonome.tsx l'importe en PREMIER : les modules s'évaluent dans l'ordre des imports, donc `mode.autonome` est déjà vrai
// quand App.tsx (liste des pages) et les écrans sont évalués. Le moteur est choisi ici, jamais à l'exécution par l'utilisateur.
import { mode } from "../shared/mode";
import { demarrerMoteurAutonome } from "../autonome/moteur";

mode.autonome = true;
demarrerMoteurAutonome();
