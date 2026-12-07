import { Router } from "express";
import { db, allShows } from "../../data/db";
import { ah, HttpError } from "../http";
import * as tvmaze from "../../sources/tvmaze";
import * as betaseries from "../../sources/betaseries";
import { searchAnilist, fetchMedia } from "../../sources/anilist";
import { tvmazeFetch } from "../../sources/fetch";
import { getApiKey } from "../../data/db";

export const settingsRouter = Router();
export const keysRouter = Router();
export const searchRouter = Router();

// ---------- Réglages ----------
const TRACKER_KEYS = ["primary_tracker", "primary_tracker_library", "primary_tracker_agenda", "primary_tracker_audit"];
const TRACKER_VALUE = /^[a-z0-9_-]{1,32}$/;

settingsRouter.get("/", (_req, res) => {
  const out: Record<string, string> = {};
  for (const s of db.prepare(`SELECT key, value FROM settings WHERE key IN (${TRACKER_KEYS.map(() => "?").join(",")})`).all(...TRACKER_KEYS) as any[]) out[s.key] = s.value;
  out.primary_tracker ||= "plex";
  for (const k of TRACKER_KEYS.slice(1)) out[k] ||= out.primary_tracker;
  res.json(out);
});

settingsRouter.post("/", (req, res) => {
  const upsert = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)");
  db.transaction(() => {
    for (const k of TRACKER_KEYS) {
      const v = req.body?.[k];
      if (!v) continue;
      if (typeof v !== "string" || !TRACKER_VALUE.test(v)) throw new HttpError(400, `Valeur invalide pour ${k}`);
      upsert.run(k, v);
    }
  })();
  res.json({ success: true });
});

// ---------- Clés d'API ----------
const MASK = "••••";
const mask = (v: string | null) => (v ? `${MASK}${v.slice(-4)}` : "");
const isMasked = (v: unknown) => typeof v === "string" && v.startsWith(MASK);

const LINK_COLUMN: Record<string, string> = { tvmaze: "tvmaze_id", anilist: "anilist_id", betaseries: "betaseries_id", tmdb: "tmdb_id", tvdb: "tvdb_id", trakt: "trakt_id" };

/** Les clés ne sont jamais renvoyées en clair : seuls les 4 derniers caractères. */
keysRouter.get("/", (_req, res) => {
  const library = allShows();
  const rows = db.prepare("SELECT * FROM api_keys").all() as any[];
  res.json(rows.map((k) => {
    const col = LINK_COLUMN[k.service];
    const linked = col ? library.filter((s) => s[col]).length : 0;
    return {
      ...k, api_key: mask(k.api_key), secret_key: mask(k.secret_key),
      stats: { linked, total: library.length, sync_ok: linked > 0, last_sync: k.updated_at },
    };
  }));
});

keysRouter.post("/", (req, res) => {
  const { service, api_key, secret_key } = req.body || {};
  if (!service || typeof service !== "string") throw new HttpError(400, "Service name required");
  const old = db.prepare("SELECT api_key, secret_key FROM api_keys WHERE service = ?").get(service) as any;
  // Une valeur absente ou masquée (renvoyée telle quelle par l'interface) ne remplace pas la valeur existante.
  const keep = (next: unknown, prev?: string) => (next === undefined || next === null || isMasked(next) ? prev ?? null : String(next));
  db.prepare(`
    INSERT INTO api_keys (service, api_key, secret_key) VALUES (?, ?, ?)
    ON CONFLICT(service) DO UPDATE SET api_key = EXCLUDED.api_key, secret_key = EXCLUDED.secret_key, updated_at = CURRENT_TIMESTAMP
  `).run(service, keep(api_key, old?.api_key), keep(secret_key, old?.secret_key));
  res.json({ success: true });
});

keysRouter.delete("/:service", (req, res) => {
  db.prepare("DELETE FROM api_keys WHERE service = ?").run(req.params.service);
  res.json({ success: true });
});

// ---------- Lien IMDb collé : fiche TVMaze correspondante ----------
searchRouter.get("/imdb/:tt", ah(async (req, res) => {
  if (!/^tt\d{5,10}$/.test(req.params.tt)) throw new HttpError(400, "Identifiant IMDb invalide");
  const f = await tvmaze.ficheParIdExterne("imdb", req.params.tt);
  if (!f) throw new HttpError(404, "Aucune fiche TVMaze pour cet identifiant IMDb");
  res.json(f);
}));

// ---------- Aperçu d'une fiche (avant de relier) ----------
searchRouter.get("/:service/:id", ah(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Identifiant invalide");
  if (req.params.service === "tvmaze") {
    const r = await tvmazeFetch(`https://api.tvmaze.com/shows/${id}?embed=episodes`);
    if (!r.ok) throw new HttpError(404, "Fiche introuvable sur TVMaze");
    const d: any = await r.json();
    return res.json({ name: d.name, year: d.premiered ? String(d.premiered).slice(0, 4) : null, episodes: Array.isArray(d._embedded?.episodes) ? d._embedded.episodes.length : 0 });
  }
  if (req.params.service === "anilist") {
    const m = (await fetchMedia([id])).get(id);
    if (!m) throw new HttpError(404, "Fiche introuvable sur AniList");
    return res.json({ name: m.title?.english || m.title?.romaji || `AniList ${id}`, year: String(m.seasonYear ?? m.startDate?.year ?? "") || null, episodes: m.episodes ?? m.airingSchedule?.nodes.length ?? 0 });
  }
  throw new HttpError(400, "Aperçu non disponible pour ce service");
}));

// ---------- Recherche ----------
searchRouter.get("/:service", ah(async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q : "";
  if (!q) throw new HttpError(400, "Missing query");
  if (req.params.service === "tvmaze") {
    const data = (await tvmaze.searchShows(q)) || [];
    return res.json(data.map((i: any) => ({
      id: i.show.id, name: i.show.name, year: i.show.premiered?.split("-")[0],
      thumb: i.show.image?.medium, network: i.show.network?.name || i.show.webChannel?.name, type: i.show.type ?? null, language: i.show.language ?? null, status: i.show.status ?? null,
    })));
  }
  if (req.params.service === "anilist") return res.json(await searchAnilist(q));
  if (req.params.service === "betaseries") {
    const key = getApiKey("betaseries");
    if (!key) throw new HttpError(400, "BetaSeries API key missing");
    return res.json((await betaseries.searchShows(q, key)).map((i: any) => ({
      id: i.id, name: i.title, year: i.creation, thumb: i.images?.poster, network: i.network,
    })));
  }
  throw new HttpError(400, "Unsupported service");
}));
