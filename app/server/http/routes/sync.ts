import { Router } from "express";
import { db, allShows, queryShowsAgenda, queryShowsPossedees, getTracker, getApiKey, Show } from "../../data/db";
import { incrementalSync, syncStreams } from "../../domains/plex/plexsync";
import { routesSyncAmis } from "./raccord-amis";
import { ah, HttpError, logError } from "../http";
import { resolveAccessOpt } from "../../domains/catalogue/catalog";
import { performShowAudit } from "../../domains/audit/audit";
import { refreshFromTracker } from "../../domains/catalogue/metadata";
import { syncStatus, forEachBatch, startSync, endSync } from "../../domains/plex/sync-status";

export const syncRouter = Router();

syncRouter.get("/progress", (_req, res) => res.json(syncStatus));

syncRouter.get("/runs", (_req, res) => {
  res.json(db.prepare(`SELECT r.id, so.name AS source_name, r.kind, r.started_at, r.finished_at, r.added, r.modified, r.removed, r.failed
    FROM sync_runs r LEFT JOIN sources so ON so.id = r.source_id ORDER BY r.id DESC LIMIT 20`).all());
});

syncRouter.post("/plex/incremental", ah(async (req, res) => {
  const t0 = Date.now();
  const r = await incrementalSync(req.body?.source, req.body?.add_new !== false);
  res.json({ ...r, seconds: Math.round((Date.now() - t0) / 100) / 10 });
}));

/** Serveurs partagés par des amis : routes regroupées dans le raccord (absentes de la version sans amis). */
syncRouter.use(routesSyncAmis);

/** Pistes audio et sous-titres (opt-in, long, reprenable) ; ?limit=N pour tester. */
syncRouter.post("/streams", ah(async (req, res) => {
  const limit = Number(req.query.limit) > 0 ? Number(req.query.limit) : undefined;
  res.json(await syncStreams(limit, req.body?.source));
}));

// « plex/library » avant « :service/library » (même motif, la route fixe doit passer en premier).
syncRouter.post("/plex/library", ah(async (req, res) => {
  const access = resolveAccessOpt(req.body?.source);
  const shows = allShows();
  const tracker = getTracker("library");
  const bsKey = getApiKey("betaseries");
  let syncedCount = 0;
  startSync("plex-library", shows.length, "Sync Bibliothèque Plex");
  try {
    await forEachBatch(shows, 5, "plex-library", async (show) => {
      if (!show.server_url && !access) return;
      if (await performShowAudit(show, access, tracker, bsKey)) syncedCount++;
    });
  } finally {
    endSync("plex-library");
  }
  res.json({ success: true, syncedCount });
}));

/** Une sync de bibliothèque ou d'agenda : TVMaze = métadonnées complètes, BetaSeries = métadonnées complètes aussi. */
async function syncService(service: string, module: "library" | "agenda", res: any) {
  if (service !== "tvmaze" && service !== "betaseries" && service !== "anilist") throw new HttpError(400, `Sync non implémenté pour ${service}`);
  const bsKey = getApiKey("betaseries");
  if (service === "betaseries" && !bsKey) throw new HttpError(400, "Clé BetaSeries manquante");

  const shows = module === "agenda" ? queryShowsAgenda("ORDER BY s.id") : allShows();
  let syncedCount = 0;
  const key = `${service}-${module}`;
  startSync(key, shows.length, `Sync ${module === "library" ? "Bibliothèque" : "Agenda"} ${service}`);
  try {
    await forEachBatch(shows, 5, key, async (show: Show) => {
      try {
        if (await refreshFromTracker(show, service, bsKey)) syncedCount++;
      } catch (e) {
        logError(`Sync ${service} échouée`, e);
      }
    });
  } finally {
    endSync(key);
  }
  res.json({ success: true, syncedCount });
}

syncRouter.post("/:service/library", ah((req, res) => syncService(req.params.service, "library", res)));
syncRouter.post("/:service/agenda", ah((req, res) => syncService(req.params.service, "agenda", res)));

syncRouter.post("/:service/audit", ah(async (req, res) => {
  const service = req.params.service;
  const bsKey = getApiKey(service);
  if (!bsKey && service !== "tvmaze" && service !== "anilist" && service !== "plex") throw new HttpError(400, `Clé ${service} manquante`);

  const shows = queryShowsPossedees("WHERE sa.url IS NOT NULL AND s.removed_at IS NULL ORDER BY s.id");
  const key = `${service}-audit`;
  const results: any[] = [];
  startSync(key, shows.length, `Audit ${service}`);
  try {
    await forEachBatch(shows, 1, key, async (show) => {
      const r = await performShowAudit({ ...show, preferred_agent: null }, null, service, bsKey, false);
      if (r) results.push(r);
    });
  } finally {
    endSync(key);
  }
  res.json(results);
}));
