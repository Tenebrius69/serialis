import { Router } from "express";
import { ah, HttpError } from "../http";
import { arreter, demarrer, episodesDe, listePropre, relais } from "../../domains/plex/plexplay";

export const watchRouter = Router();

/** Texte d'une liste de lecture, 2 Mo au plus. */
async function texteBorne(corps: NodeJS.ReadableStream): Promise<string> {
  const l: Buffer[] = []; let n = 0;
  for await (const c of corps) { n += (c as Buffer).length; if (n > 2_000_000) throw new HttpError(424, "Liste de lecture trop longue"); l.push(c as Buffer); }
  return Buffer.concat(l).toString("utf8");
}

watchRouter.get("/serie/:id", ah(async (req, res) => { res.json(await episodesDe(req.params.id)); }));
watchRouter.post("/start", ah(async (req, res) => {
  const { serie, episode } = req.body ?? {};
  if ((typeof serie !== "number" && typeof serie !== "string") || typeof episode !== "string") throw new HttpError(400, "Épisode requis");
  res.json(await demarrer(String(serie), episode));
}));
watchRouter.post("/stop", (req, res) => { if (typeof req.body?.id === "string") arreter(req.body.id); res.json({ success: true }); });

watchRouter.get("/flux/:id/*", ah(async (req, res) => {
  const chemin = String((req.params as any)[0]);
  const r = await relais(req.params.id, chemin);
  res.setHeader("Cache-Control", "no-store");
  if (chemin.endsWith(".m3u8")) {
    try { res.type("application/vnd.apple.mpegurl").send(listePropre(await texteBorne(r.corps), req.params.id)); } finally { r.fermer(); }
    return;
  }
  const type = r.type.split(";")[0].trim().toLowerCase();
  res.setHeader("Content-Type", /^(video|audio)\/[\w.+-]+$/.test(type) || type === "text/vtt" ? type : "application/octet-stream");
  if (r.taille != null) res.setHeader("Content-Length", String(r.taille));
  res.setTimeout(60_000, () => { r.fermer(); res.destroy(); });
  res.on("close", () => r.fermer());
  r.corps.on("error", () => res.destroy());
  r.corps.pipe(res);
}));
