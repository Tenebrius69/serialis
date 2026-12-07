import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { HOST, PORT, IS_PROD, JSON_LIMIT } from "./server/config";
import "./server/data/db";
import { errorHandler, logError } from "./server/http/http";
import { securite } from "./server/http/security";
import { authRouter, modeInstallation, nouveauCodeInstallation, purgerSessions, requireAuth } from "./server/http/auth";
import { identifiantClientPlex } from "./server/domains/plex/identifiant-client";
import { plexRouter } from "./server/http/routes/plex";
import { libraryRouter } from "./server/http/routes/library";
import { agendaRouter } from "./server/http/routes/agenda";
import { syncRouter } from "./server/http/routes/sync";
import { listSources } from "./server/domains/reglages/sources";
import { settingsRouter, keysRouter, searchRouter } from "./server/http/routes/settings";
import { watchRouter } from "./server/http/routes/watch";
import { bootstrapSources } from "./server/domains/plex/plexsync";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  // Écoute sur le réseau sans mot de passe : mode installation (données fermées, code affiché dans les journaux).
  if (modeInstallation()) nouveauCodeInstallation();
  identifiantClientPlex();
  purgerSessions();
  const app = express();
  app.disable("x-powered-by");
  app.use(securite);
  app.use(express.json({ limit: JSON_LIMIT }));

  // Contrôle de santé (utilisable avec wget http://127.0.0.1:3000/api/health)
  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  app.use("/api/auth", authRouter);
  app.use("/api", requireAuth);

  app.use("/api/plex", plexRouter);
  app.use("/api/watch", watchRouter);
  app.use("/api/library", libraryRouter);
  app.use("/api/agenda", agendaRouter);
  app.use("/api/sync", syncRouter);
  app.use("/api/settings", settingsRouter);
  app.use("/api/keys", keysRouter);
  app.use("/api/search", searchRouter);
  app.get("/api/sources", (_req, res) => res.json(listSources()));
  app.use("/api", (_req, res) => res.status(404).json({ error: "Route inconnue" }));
  app.use(errorHandler);

  if (IS_PROD) {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "dist", "index.html")));
  } else {
    // Vite n'est chargé qu'en développement (absent de l'image de production).
    const { createServer } = await import("vite");
    const vite = await createServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Serveur démarré sur http://${HOST}:${PORT}`);
    if (modeInstallation()) return;
    bootstrapSources().catch(() => console.warn("Initialisation des sources impossible pour le moment"));
  });
}

startServer().catch((e) => {
  logError("Démarrage impossible", e);
  process.exit(1);
});
