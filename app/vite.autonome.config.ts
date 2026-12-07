// Build de la version autonome (PWA) : entrée autonome.html -> dist-autonome/ (jamais mêlé à dist/, qui reste celui de Sérialis PC).
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// Version : variable SERIALIS_VERSION (construction Docker, où ../VERSION est hors du contexte), sinon fichier VERSION du dépôt.
const lireVersion = () => {
  const env = process.env.SERIALIS_VERSION?.trim();
  if (env && /^\d+\.\d+\.\d+/.test(env)) return env;
  const f = path.resolve(__dirname, "../VERSION");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim() : "inconnue";
};
const VERSION = lireVersion();

/** Liste relative (avec « ./ ») de tous les fichiers d'un dossier, sans le service worker. */
function lister(dossier: string, base = ""): string[] {
  return fs.readdirSync(path.join(dossier, base), { withFileTypes: true }).flatMap((d) => {
    const rel = base ? `${base}/${d.name}` : d.name;
    return d.isDirectory() ? lister(dossier, rel) : d.name === "sw.js" ? [] : [rel];
  });
}

/** La page est servie comme index.html ; le service worker et le manifeste de Sérialis PC (copiés de public/) ne conviennent pas. */
function sortieAutonome(): Plugin {
  let dossier = "";
  return {
    name: "sortie-autonome",
    configResolved(c) { dossier = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      for (const f of ["sw.js", "manifest.webmanifest"]) fs.rmSync(path.join(dossier, f), { force: true });
      fs.renameSync(path.join(dossier, "autonome.html"), path.join(dossier, "index.html"));
      // Manifeste et service worker PROPRES à l'autonome (modèles dans pwa-autonome/) ; version du cache = empreinte du contenu du build.
      fs.copyFileSync(path.resolve("pwa-autonome/manifest.webmanifest"), path.join(dossier, "manifest.webmanifest"));
      const fichiers = lister(dossier).sort();
      const empreinte = crypto.createHash("sha256");
      for (const f of fichiers) empreinte.update(f).update(fs.readFileSync(path.join(dossier, f)));
      const precache = ["./", ...fichiers.map((f) => `./${f}`)];
      const modele = fs.readFileSync(path.resolve("pwa-autonome/sw.js"), "utf8");
      fs.writeFileSync(path.join(dossier, "sw.js"), modele.replace("__VERSION__", empreinte.digest("hex").slice(0, 12)).replace("__PRECACHE__", JSON.stringify(precache)));
    },
  };
}

export default defineConfig({
  define: { __SERIALIS_VERSION__: JSON.stringify(VERSION) },
  plugins: [react(), tailwindcss(), sortieAutonome()],
  build: { outDir: "dist-autonome", emptyOutDir: true, rollupOptions: { input: "autonome.html" } },
});
