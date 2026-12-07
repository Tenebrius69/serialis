import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import fs from "node:fs";
import path from "node:path";

// Version : variable SERIALIS_VERSION (construction Docker, où ../VERSION est hors du contexte), sinon fichier VERSION du dépôt.
const lireVersion = () => {
  const env = process.env.SERIALIS_VERSION?.trim();
  if (env && /^\d+\.\d+\.\d+/.test(env)) return env;
  const f = path.resolve(__dirname, "../VERSION");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim() : "inconnue";
};
const VERSION = lireVersion();

/** Écrit dist/version.json (version en ligne, comparée par le bouton « Vérifier les mises à jour »). */
function fichierVersion(): Plugin {
  return {
    name: "fichier-version",
    closeBundle() { fs.writeFileSync(path.resolve(__dirname, "dist/version.json"), JSON.stringify({ version: VERSION }) + "\n"); },
  };
}

export default defineConfig({
  define: { __SERIALIS_VERSION__: JSON.stringify(VERSION) },
  plugins: [react(), tailwindcss(), fichierVersion()],
  build: { outDir: "dist", emptyOutDir: true },
});
