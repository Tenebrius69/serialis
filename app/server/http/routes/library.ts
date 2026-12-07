import { accesPlexSerie, afficheAmi, analyserAmisEnSerie, sourcePossedee } from "../../domains/plex/raccord-amis";
import { Router } from "express";
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { db, getShowById, getShowByKey, getTracker, getApiKey, setShowFields, libraryList, queryShows, queryShowsPossedees, sqlSeriePossedee } from "../../data/db";
import { ah, HttpError, logError } from "../http";
import { plexFetch, plexJson } from "../../sources/fetch";
import { publicShow, THUMB_DIR } from "../../domains/plex/plex";
import { extractPlexIds } from "../../../core/identifiants";
import { suggestionsFromPlex } from "../../domains/catalogue/suggestions";
import { lookupNewShow, refreshFromTracker, storeSeasonsInfo } from "../../domains/catalogue/metadata";
import { buildAudits, plexOnlySeasons, resolveAccess, resolveAccessOpt } from "../../domains/catalogue/catalog";
import { applyLink, buildIdentification, checkTypes, confirmLink, identDetail, relinkSeries, identifyRunning, typesRunning } from "../../domains/identification/identify";
import { bootstrapSources } from "../../domains/plex/plexsync";
import { entriesFor, mainEntry } from "../../sources/animemap";
import { fetchTrailer } from "../../sources/anilist";
import { normalizeStatus } from "../../../core/statuts";
import { performShowAudit, enrichFromPlex } from "../../domains/audit/audit";
import { forEachBatch, startSync, stepSync, endSync, syncStatus } from "../../domains/plex/sync-status";

export const libraryRouter = Router();
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

// ---------- Liste, ajout, suppression ----------
libraryRouter.get("/", (_req, res) => {
  res.json(libraryList().map(publicShow));
});

libraryRouter.post("/", ah(async (req, res) => {
  const { rating_key, title, year, thumb, summary, source } = req.body || {};
  if (!rating_key || !title) throw new HttpError(400, "rating_key et title requis");

  const access = resolveAccessOpt(source);
  const meta = await lookupNewShow(title, year, getTracker("library"), getApiKey("betaseries"), {
    tvdb_id: Number(req.body.tvdb_id) || null, imdb_id: typeof req.body.imdb_id === "string" && /^tt\d+$/.test(req.body.imdb_id) ? req.body.imdb_id : null,
  });
  let id: number;
  try {
    id = db.transaction(() => {
      const sid = Number(db.prepare("INSERT INTO series (rating_key, title, year, thumb, summary, status) VALUES (?, ?, ?, ?, ?, ?)")
        .run(String(rating_key), title, year ?? null, thumb ?? null, summary ?? null, normalizeStatus(meta.status)).lastInsertRowid);
      setShowFields(sid, { tvmaze_id: meta.tvmaze_id, betaseries_id: meta.betaseries_id });
      if (meta.info) storeSeasonsInfo(sid, meta.betaseries_id && !meta.tvmaze_id ? "betaseries" : "tvmaze", meta.info);
      return sid;
    })();
  } catch (e: any) {
    if (String(e?.code).startsWith("SQLITE_CONSTRAINT")) throw new HttpError(400, "Show already in library or invalid data");
    throw e;
  }

  // Premier audit en arrière-plan
  const added = getShowById(id)!;
  performShowAudit(added, access, getTracker("audit"), getApiKey("betaseries")).catch(() => {});
  res.json({ success: true, status: meta.status, id });
}));

// Routes fixes déclarées AVANT les routes à paramètre (« :id », « :rating_key »), sinon elles sont masquées.
libraryRouter.delete("/", (req, res) => {
  if (req.body?.confirm !== "REINITIALISER") throw new HttpError(400, 'Confirmation requise : {"confirm":"REINITIALISER"}');
  db.prepare("DELETE FROM series").run();
  res.json({ success: true });
});

libraryRouter.post("/update-server-info", (req, res) => {
  resolveAccess(req.body?.source);
  bootstrapSources().catch(() => {});
  res.json({ success: true, updatedCount: 0 });
});

// ---------- Identification (relier une série Plex au site de dates) ----------
libraryRouter.get("/identification", ah(async (_req, res) => {
  res.json(await buildIdentification());
}));

const trailerCache = new Map<number, { t: number; youtube: string | null }>();
/** Bande-annonce d'une série : identifiant YouTube fourni par AniList (null si inconnu) et lien de recherche de secours. */
libraryRouter.get("/:id(\\d+)/trailer", ah(async (req, res) => {
  const show = getShowById(Number(req.params.id));
  if (!show) throw new HttpError(404, "Série introuvable");
  const saison = Math.floor(Number(req.query.saison));
  const mots = [show.title, saison > 0 && saison < 100 ? `saison ${saison}` : "", "bande annonce VF VOSTFR"].filter(Boolean).join(" ");
  const recherche = `https://www.youtube.com/results?search_query=${encodeURIComponent(mots)}`;
  const hit = trailerCache.get(show.id);
  if (hit && Date.now() - hit.t < 86400000) return res.json({ youtube: hit.youtube, recherche });
  let youtube: string | null = null;
  try {
    const aid = show.anilist_id || await entriesFor(show).then((l) => (l.length ? mainEntry(l).id : 0));
    if (aid) youtube = await fetchTrailer(aid);
    trailerCache.set(show.id, { t: Date.now(), youtube });
  } catch (e) { logError("bande-annonce", e); }
  res.json({ youtube, recherche });
}));

libraryRouter.get("/:id(\\d+)/identification", ah(async (req, res) => { res.json(await identDetail(Number(req.params.id))); }));
libraryRouter.post("/:id(\\d+)/identification/confirm", ah(async (req, res) => { res.json(await confirmLink(Number(req.params.id), req.body?.confirmed !== false)); }));

libraryRouter.post("/identification/types", ah(async (_req, res) => {
  if (typesRunning()) throw new HttpError(409, "Un contrôle des animés est déjà en cours");
  res.json(await checkTypes());
}));

libraryRouter.post("/identification/relink", ah(async (req, res) => {
  if (identifyRunning()) throw new HttpError(409, "Une identification est déjà en cours");
  const raw = req.body?.ids;
  const ids = Array.isArray(raw) ? raw.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 5000) : undefined;
  res.json(await relinkSeries(ids));
}));

// ---------- Audit ----------
libraryRouter.get("/audit/last", (_req, res) => {
  // Séries du propriétaire + séries d'amis actives analysées (la source en pause, en accès perdu ou retirée disparaît : règle « visible »).
  const shows = queryShows("WHERE s.audited_at IS NOT NULL AND s.removed_at IS NULL ORDER BY s.id");
  if (!shows.length) return res.json({ data: [], tracker: "tvmaze" });
  const last = db.prepare("SELECT tracker FROM audit_results ORDER BY updated_at DESC, id DESC LIMIT 1").get() as any;
  const updated = (db.prepare(`SELECT MAX(audited_at) m FROM series s WHERE s.id IN (SELECT value FROM json_each(?))`).get(JSON.stringify(shows.map((x) => x.id))) as any).m;
  res.json({ data: buildAudits(shows), tracker: last?.tracker || getTracker("audit"), updated_at: updated });
});

const saveAudit = (data: unknown, tracker: string) => {
  db.transaction(() => {
    db.prepare("DELETE FROM audit_results").run();
    db.prepare("INSERT INTO audit_results (data, tracker) VALUES (?, ?)").run(JSON.stringify(data), tracker);
  })();
};

libraryRouter.post("/audit/save", (req, res) => {
  saveAudit(req.body?.data, String(req.body?.tracker || "plex"));
  res.json({ success: true });
});

libraryRouter.get("/audit", ah(async (req, res) => {
  const access = resolveAccessOpt(str(req.query.source));
  const sections = str(req.query.section_ids)?.split(",") ?? null;
  const force = req.query.force === "true";
  const tracker = getTracker("audit");
  const bsKey = getApiKey("betaseries");

  const shows = queryShowsPossedees("WHERE s.removed_at IS NULL ORDER BY s.id")
    .filter((s) => (s.server_url && s.server_token) || access);
  // Séries d'amis actives (choisies une à une) : lues chez l'ami, une par une et avec limite, sous le verrou des lectures d'amis.
  const amis = queryShows("WHERE s.removed_at IS NULL AND so.owned = 0 ORDER BY s.source_id, s.id");
  if (!shows.length && !amis.length) return res.json([]);

  const results: any[] = [];
  const garder = (result: any) => {
    if (!result) return;
    if (sections && result.librarySectionID && !sections.includes(String(result.librarySectionID))) return;
    results.push(result);
  };
  startSync("audit-global", shows.length + amis.length, "Audit Global");
  try {
    await forEachBatch(shows, 5, "audit-global", async (show) => {
      let result: any = null;
      if (!force && show.last_audit_at) result = buildAudits([show])[0];
      result ??= await performShowAudit(show, access, tracker, bsKey);
      garder(result);
    });
    const aAnalyser = amis.filter((s) => force || !s.last_audit_at);
    for (const s of amis) if (!aAnalyser.includes(s)) garder(buildAudits([s])[0]);
    await analyserAmisEnSerie(aAnalyser, async (s) => { garder(await performShowAudit(s, null, tracker, bsKey, true, true)); }, (n) => stepSync("audit-global", shows.length + amis.length - aAnalyser.length + n));
  } finally {
    endSync("audit-global");
  }
  try { saveAudit(results, tracker); } catch (e) { logError("Sauvegarde de l'audit échouée", e); }
  res.json(results);
}));

libraryRouter.get("/audit-betaseries", ah(async (_req, res) => {
  const key = getApiKey("betaseries");
  if (!key) throw new HttpError(400, "Clé BetaSeries manquante");
  const { searchShows, fetchAuditEpisodes } = await import("../../sources/betaseries");
  const out: any[] = [];
  for (const show of queryShowsPossedees("WHERE EXISTS (SELECT 1 FROM external_ids x WHERE x.series_id = s.id AND x.service = 'tvmaze')")) {
    try {
      const bsShow = (await searchShows(show.title, key))[0];
      if (!bsShow) continue;
      out.push({ id: show.id, title: show.title, bs_id: bsShow.id, bs_count: (await fetchAuditEpisodes(bsShow.id, key)).length, status: bsShow.status });
    } catch (e) { logError("Audit BetaSeries échoué", e); }
  }
  res.json(out);
}));

/** Données d'audit d'UNE série, lues en base (aucun appel à Plex ni aux trackers) : sert la fiche série. */
libraryRouter.get("/:id/audit-data", ah(async (req, res) => {
  const show = getShowById(req.params.id);
  if (!show) throw new HttpError(404, "Show not found");
  const audit = buildAudits([show])[0] ?? { id: show.id, rating_key: show.rating_key, librarySectionID: show.section_key ?? null, title: show.title, thumb: null, status: show.status, seasons: [] };
  res.json({ ...audit, plexOnlySeasons: plexOnlySeasons(show.id) });
}));

libraryRouter.get("/audit/:id", ah(async (req, res) => {
  const show = getShowById(req.params.id);
  if (!show) throw new HttpError(404, "Show not found");
  const result = await performShowAudit(show, resolveAccessOpt(str(req.query.source)), getTracker("audit"), getApiKey("betaseries"));
  if (!result) throw new HttpError(500, "Audit failed");
  res.json(result);
}));

// ---------- Synchronisation et liaison d'une série ----------
libraryRouter.post("/sync/:rating_key", ah(async (req, res) => {
  const { rating_key } = req.params;
  const show = getShowByKey(rating_key);
  if (!show) throw new HttpError(404, "Show not found");

  const agent = show.preferred_agent || "default";
  const key = `sync-${rating_key}`;
  startSync(key, 1, `Sync ${show.title}`);
  try {
    const bsKey = getApiKey("betaseries");
    if (agent === "anilist" || (agent === "default" && show.anilist_id && !show.tvmaze_id && !show.betaseries_id)) {
      const an = await refreshFromTracker(show, "anilist", null);
      if (an) return res.json({ success: true, anilist_id: an.anilist_id, status: an.status, seasons_info: an.info });
    }
    const tryBetaSeries = agent === "betaseries" || (agent === "default" && show.betaseries_id && !show.tvmaze_id);
    const bs = tryBetaSeries ? await refreshFromTracker(show, "betaseries", bsKey) : null;
    if (bs) return res.json({ success: true, betaseries_id: bs.betaseries_id, seasons_info: bs.info });

    const tv = await refreshFromTracker(show, "tvmaze", null);
    if (tv) return res.json({ success: true, tvmaze_id: tv.tvmaze_id, status: tv.status, seasons_info: tv.info });
    throw new HttpError(404, "Show not found on metadata services");
  } finally {
    syncStatus[key].current = 1;
    endSync(key);
  }
}));

libraryRouter.post("/link/:rating_key", ah(async (req, res) => {
  const show = getShowByKey(req.params.rating_key);
  if (!show) throw new HttpError(404, "Show not found");
  const tv = Number(req.body?.tvmaze_id), bs = Number(req.body?.betaseries_id), an = Number(req.body?.anilist_id);
  const service = tv > 0 ? "tvmaze" : an > 0 ? "anilist" : "betaseries";
  const id = tv > 0 ? tv : an > 0 ? an : bs;
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Identifiant de liaison invalide");
  const result = await applyLink(show, service, id, getApiKey("betaseries"));
  // Plex fait foi : après un changement de lien, relire sa fiche (titre, année, affiche, identifiants).
  // Série d'un serveur partagé : relecture sautée (jamais d'accès local avec le jeton de l'ami).
  const acc = !sourcePossedee(show.source_id) ? null : (accesPlexSerie(show) ?? resolveAccessOpt());
  if (acc) await enrichFromPlex(getShowById(show.id)!, acc.url, acc.token).catch((e) => logError("Lien : relecture Plex impossible", e));
  res.json(result);
}));

// ---------- Propositions de fiche d'après les identifiants de Plex ----------
libraryRouter.get("/:id/suggestions", ah(async (req, res) => {
  const show = getShowById(req.params.id);
  if (!show) throw new HttpError(404, "Série introuvable");
  if (!sourcePossedee(show.source_id)) throw new HttpError(409, "Indisponible pour une série d'un serveur partagé");
  const acc = accesPlexSerie(show) ?? resolveAccessOpt();
  if (!acc) throw new HttpError(400, "Aucun serveur Plex enregistré");
  const data = await plexJson(acc.url, `/library/metadata/${show.rating_key}`, acc.token);
  const metadata = data?.MediaContainer?.Metadata?.[0];
  if (!metadata) throw new HttpError(424, "Plex n'a pas donné la fiche de cette série");
  res.json({ plex: { title: metadata.title ?? show.title, year: metadata.year ?? null, originalTitle: metadata.originalTitle ?? null }, suggestions: await suggestionsFromPlex(metadata) });
}));

// ---------- Opérations par identifiant ----------
/** Vignette réduite (≈ 300 px) : redimensionnée par Plex puis gardée sur disque ; l'original (≈ 800 Ko) n'est lu qu'en repli. */
libraryRouter.get("/:id/thumb", ah(async (req, res) => {
  const show = getShowById(req.params.id);
  if (!show?.thumb || !show.server_url || !show.server_token) throw new HttpError(404, "No thumbnail");
  if (!sourcePossedee(show.source_id)) {
    const a = await afficheAmi(show.id, show.source_id!, show.thumb, req.query.w);
    if (!a) throw new HttpError(404, "No thumbnail");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type(a.type);
    return a.fichier ? res.sendFile(a.fichier) : res.send(a.corps);
  }
  const demande = Number(req.query.w) || 300;
  const w = [150, 300, 600].reduce((a, b) => (Math.abs(b - demande) < Math.abs(a - demande) ? b : a));
  const file = path.join(THUMB_DIR, `${show.id}-${w}-${createHash("sha1").update(show.thumb).digest("hex").slice(0, 8)}.jpg`);
  res.setHeader("Cache-Control", "private, max-age=604800");
  res.type("image/jpeg");
  if (fs.existsSync(file)) return res.sendFile(file);

  let r = await plexFetch(show.server_url, `/photo/:/transcode?width=${w}&height=${Math.round(w * 1.5)}&minSize=1&upscale=1&url=${encodeURIComponent(show.thumb)}`, show.server_token, { headers: { Accept: "image/*" } }).catch(() => null);
  if (!r?.ok) r = await plexFetch(show.server_url, show.thumb, show.server_token, { headers: { Accept: "image/*" } });
  if (!r.ok) throw new HttpError(r.status, "Thumbnail unavailable");
  const buf = Buffer.from(await r.arrayBuffer());
  try { fs.mkdirSync(THUMB_DIR, { recursive: true }); fs.writeFileSync(file, buf); } catch { /* cache facultatif */ }
  res.send(buf);
}));


libraryRouter.post("/:id/agent", (req, res) => {
  const agent = req.body?.agent;
  setShowFields(Number(req.params.id), { preferred_agent: agent === "tvmaze" || agent === "betaseries" || (agent === "anilist" && getShowById(Number(req.params.id))?.anilist_id) ? agent : null });
  res.json({ success: true });
});

libraryRouter.post("/:id/favorite", (req, res) => {
  const v = req.body?.favorite;
  if (typeof v !== "boolean") throw new HttpError(400, "Valeur de favori invalide");
  if (!getShowById(Number(req.params.id))) throw new HttpError(404, "Série introuvable");
  setShowFields(Number(req.params.id), { favorite: v ? 1 : 0 });
  res.json({ success: true });
});

libraryRouter.post("/:id/numbering", (req, res) => {
  const v = req.body?.numbering;
  if (v !== null && v !== "absolute") throw new HttpError(400, "Valeur de numérotation invalide");
  if (!getShowById(Number(req.params.id))) throw new HttpError(404, "Série introuvable");
  setShowFields(Number(req.params.id), { numbering: v });
  res.json({ success: true });
});

libraryRouter.post("/:id/streaming-url", (req, res) => {
  const u = req.body?.url;
  if (u != null && u !== "") {
    let ok = typeof u === "string" && u.length <= 500;
    if (ok) { try { const x = new URL(u); ok = /^https?:$/.test(x.protocol) && !x.username && !x.password; } catch { ok = false; } }
    if (!ok) throw new HttpError(400, "Adresse de streaming invalide (http ou https, 500 caractères au plus)");
  }
  setShowFields(Number(req.params.id), { streaming_url: u || null });
  res.json({ success: true });
});

/** Le paramètre est la clé Plex (rating_key) de la série, comme l'attend l'interface. */
libraryRouter.post("/:id/sync-plex", ah(async (req, res) => {
  const show = getShowByKey(req.params.id);
  if (!show) throw new HttpError(404, "Série non trouvée");
  if (!sourcePossedee(show.source_id)) throw new HttpError(409, "Indisponible pour une série d'un serveur partagé");
  const acc = req.body?.source ? resolveAccess(req.body.source) : (accesPlexSerie(show) ?? resolveAccess());

  const data = await plexJson(acc.url, `/library/metadata/${show.rating_key}`, acc.token);
  const metadata = data?.MediaContainer?.Metadata?.[0];
  if (!metadata) throw new HttpError(502, "Échec de la récupération des données Plex");
  const ids = extractPlexIds(metadata);
  setShowFields(show.id, { title: metadata.title, year: metadata.year, thumb: metadata.thumb, summary: metadata.summary, tvdb_id: ids.tvdb, tmdb_id: ids.tmdb });
  res.json(publicShow(getShowById(show.id)!));
}));

// Suppression d'une série (en dernier : « :rating_key » masquerait les routes fixes)
libraryRouter.delete("/:rating_key", (req, res) => {
  db.prepare(`DELETE FROM series WHERE rating_key = ? AND ${sqlSeriePossedee("series")}`).run(req.params.rating_key);
  res.json({ success: true });
});
