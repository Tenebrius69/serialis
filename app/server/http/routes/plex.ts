import { sectionsSeries, elementsSection, cheminSection, cheminMetadonneesLot, clesValides, episodesParCle, resumeSerie } from "../../../core/synchro-plex";
import { Router } from "express";
import { ah, HttpError, logError } from "../http";
import { db } from "../../data/db";
import { plexFetch, plexJson } from "../../sources/fetch";
import { plexTv } from "../../domains/plex/plex";
import { resolveAccess } from "../../domains/catalogue/catalog";
import { bootstrapSources } from "../../domains/plex/plexsync";
import { arreterTout } from "../../domains/plex/plexplay";
import { connecter } from "../../domains/plex/plexconnect";
import { memoriserJetonCompte, oublierJetonCompte } from "../../domains/plex/raccord-amis";
import { routesPlexAmis } from "./raccord-amis";
import { identifiantClientPlex } from "../../domains/plex/identifiant-client";
import { analyserPin, cheminPin, urlAutorisationPlex } from "../../../core/plex-connexion";
import { ErreurSource } from "../../../core/sources/erreur";

export const plexRouter = Router();

const q = (v: unknown) => (typeof v === "string" ? v : "");

/** Accès Plex enregistré par la connexion ; « source » (facultatif) choisit le serveur. Jamais d'adresse ni de jeton venant du navigateur. */
function serverInfo(src: any) {
  const a = resolveAccess(src?.source);
  return { url: a.url, token: a.token };
}

// --- plex.tv : connexion par PIN ---
plexRouter.post("/pin", ah(async (req, res) => {
  // strong : fenêtre officielle de Plex (code long) ; sinon code court à recopier sur plex.tv/link.
  const strong = req.body?.strong === true;
  const brut = await plexTv(cheminPin(strong), undefined, { method: "POST", headers: { "X-Plex-Product": "Serialis" } });
  let p; try { p = analyserPin(brut); } catch (e) { if (e instanceof ErreurSource) throw new HttpError(e.status, e.message); throw e; }
  const authUrl = strong ? urlAutorisationPlex(identifiantClientPlex(), p.code) : undefined;
  res.json({ id: p.id, code: p.code, authUrl });
}));

/** État de la connexion, tenu par Sérialis et donc commun à tous les appareils. Aucun jeton n'est renvoyé. */
plexRouter.get("/status", (_req, res) => {
  const a = db.prepare("SELECT sa.source_id, so.name FROM server_access sa JOIN sources so ON so.id = sa.source_id WHERE sa.token <> '' AND so.owned = 1 ORDER BY sa.source_id LIMIT 1").get() as { source_id: number; name: string } | undefined;
  res.json(a ? { connected: true, name: a.name, source: a.source_id } : { connected: false });
});
/** Déconnexion : Sérialis oublie les jetons ; les séries et les serveurs connus restent. */
plexRouter.post("/disconnect", (_req, res) => {
  arreterTout();
  db.prepare("UPDATE server_access SET token = ''").run();
  db.prepare("UPDATE sources SET state = 'acces_perdu' WHERE owned = 0 AND state = 'actif'").run();
  oublierJetonCompte();
  res.json({ success: true });
});

/** Autorisation obtenue : retrouve et enregistre le serveur (ou renvoie la liste à choisir). Aucun jeton n'est renvoyé. */
plexRouter.post("/connect", ah(async (req, res) => {
  const token = q(req.body?.token), id = q(req.body?.id);
  if (!token || token.length > 400 || id.length > 100) throw new HttpError(400, "Autorisation Plex requise");
  const r = await connecter(token, id || undefined);
  memoriserJetonCompte(token);
  if ("server" in r) bootstrapSources().catch(() => {});
  res.json(r);
}));

plexRouter.get("/pin/:id", ah(async (req, res) => {
  if (!/^\d{1,12}$/.test(req.params.id)) throw new HttpError(400, "Identifiant invalide");
  res.json(await plexTv(`pins/${encodeURIComponent(req.params.id)}`));
}));

plexRouter.get("/user", ah(async (req, res) => {
  const token = q(req.get("x-plex-token"));
  if (!token) throw new HttpError(400, "Missing token");
  res.json(await plexTv("user", token));
}));

// --- Serveur Plex ---
plexRouter.get("/sections", ah(async (req, res) => {
  const { url, token } = serverInfo(req.query);
  const data = await plexJson(url, "/library/sections", token);
  if (!data) throw new HttpError(502, "Plex failed to get sections");
  res.json(sectionsSeries(data));
}));

plexRouter.post("/refresh/:ratingKey", ah(async (req, res) => {
  const { url, token } = serverInfo(req.body);
  const r = await plexFetch(url, `/library/metadata/${encodeURIComponent(req.params.ratingKey)}/refresh`, token, { method: "PUT" });
  if (!r.ok) throw new HttpError(r.status, "Plex failed to refresh");
  res.json({ success: true });
}));

// « all » doit être déclaré avant « :sectionId » (sinon « all » est pris pour un identifiant de section).
plexRouter.post("/scan/all", ah(async (req, res) => {
  const { url, token } = serverInfo(req.body);
  const data = await plexJson(url, "/library/sections", token);
  if (!data) throw new HttpError(502, "Failed to scan all sections");
  const sections = (data.MediaContainer.Directory || []).filter((d: any) => d.type === "show");
  for (const s of sections) {
    try { await plexFetch(url, `/library/sections/${encodeURIComponent(s.key)}/refresh`, token); }
    catch (e) { logError("Scan d'une section échoué", e); }
  }
  res.json({ success: true, count: sections.length });
}));

plexRouter.post("/scan/:sectionId", ah(async (req, res) => {
  const { url, token } = serverInfo(req.body);
  const r = await plexFetch(url, `/library/sections/${encodeURIComponent(req.params.sectionId)}/refresh`, token);
  if (!r.ok) throw new HttpError(r.status, "Plex failed to scan");
  res.json({ success: true });
}));

/** Nombre d'épisodes de quelques séries (10 au plus) : vérification par lots pendant un scan. */
plexRouter.get("/episodes", ah(async (req, res) => {
  const cles = q(req.query.keys).split(",").filter(Boolean);
  if (!clesValides(cles)) throw new HttpError(400, "Séries invalides");
  const { url, token } = serverInfo(req.query);
  const d = await plexJson(url, cheminMetadonneesLot(cles), token);
  if (!d) throw new HttpError(424, "Plex n'a pas répondu");
  res.json(episodesParCle(d));
}));

/** Séries d'une section Plex (panneau « Ajouter depuis Plex »). */
plexRouter.get("/sections/:key/items", ah(async (req, res) => {
  if (!/^\d{1,10}$/.test(req.params.key)) throw new HttpError(400, "Section invalide");
  const { url, token } = serverInfo(req.query);
  const d = await plexJson(url, cheminSection(req.params.key), token);
  if (!d) throw new HttpError(424, "Plex n'a pas donné la liste de cette section");
  res.json(elementsSection(d).map(resumeSerie));
}));

// --- Serveurs partagés par des amis : routes regroupées dans le raccord (absentes de la version sans amis) ---
plexRouter.use(routesPlexAmis);
