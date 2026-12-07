import { freemem } from "node:os";
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction, CookieOptions } from "express";
import { Router } from "express";
import { db } from "../data/db";
import { AUTH_SETUP_ANYWHERE, COOKIE_SECURE, HOTE_LOCAL, TRUST_PROXY } from "../config";
import { ah, HttpError } from "./http";

const COOKIE = "serialis_session";
const GLISSANT_MS = 30 * 86400000;
const ABSOLU_MS = 90 * 86400000;
const MDP_MIN = 10, MDP_MAX = 200;
const ESSAIS_MAX = 5, BLOCAGE_MS = 15 * 60000, DELAI_ECHEC_MS = 300;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- Mot de passe (scrypt) ----------
const scrypt = (mdp: string, sel: Buffer, N: number, r: number, p: number) =>
  new Promise<Buffer>((ok, ko) => scryptCb(mdp, sel, 64, { N, r, p, maxmem: 256 * N * r }, (e, k) => (e ? ko(e) : ok(k))));

export function verifierRegles(mdp: unknown): string | null {
  if (typeof mdp !== "string" || mdp.length < MDP_MIN) return `Le mot de passe doit contenir au moins ${MDP_MIN} caractères`;
  if (mdp.length > MDP_MAX) return `Le mot de passe ne doit pas dépasser ${MDP_MAX} caractères`;
  return null;
}

/** Format : scrypt$N$r$p$sel_b64$hash_b64. N = 2^15 (2^14 si la mémoire libre est inférieure à 512 Mo). */
export async function hacherMotDePasse(mdp: string): Promise<string> {
  const N = freemem() > 512 * 1024 * 1024 ? 1 << 15 : 1 << 14, r = 8, p = 1;
  const sel = randomBytes(16);
  const h = await scrypt(mdp, sel, N, r, p);
  return `scrypt$${N}$${r}$${p}$${sel.toString("base64")}$${h.toString("base64")}`;
}

async function verifierHachage(mdp: string, stocke: string): Promise<boolean> {
  const [alg, N, r, p, sel, h] = stocke.split("$");
  if (alg !== "scrypt" || !h) return false;
  try {
    const attendu = Buffer.from(h, "base64");
    const calcule = await scrypt(mdp, Buffer.from(sel, "base64"), Number(N), Number(r), Number(p));
    return calcule.length === attendu.length && timingSafeEqual(calcule, attendu);
  } catch { return false; }
}

const lireReglage = (k: string): string | null => (db.prepare("SELECT value FROM settings WHERE key = ?").get(k) as any)?.value ?? null;
export const mdpConfigure = () => !!lireReglage("auth_password");

/** Premier mot de passe : n'écrase jamais un mot de passe enregistré entre-temps (deux installations simultanées). */
async function definirPremierMotDePasse(mdp: string): Promise<boolean> {
  const h = await hacherMotDePasse(mdp);
  return db.prepare("INSERT INTO settings (key, value) VALUES ('auth_password', ?) ON CONFLICT(key) DO NOTHING").run(h).changes === 1;
}

export async function definirMotDePasse(mdp: string) {
  const h = await hacherMotDePasse(mdp);
  db.prepare("INSERT INTO settings (key, value) VALUES ('auth_password', ?) ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value").run(h);
}

// ---------- Sessions ----------
const empreinte = (jeton: string) => createHash("sha256").update(jeton).digest("hex");
const iso = (ms: number) => new Date(ms).toISOString();

export const purgerSessions = () => db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(iso(Date.now()));
export const detruireSessions = (sauf?: string) =>
  sauf ? db.prepare("DELETE FROM sessions WHERE token_hash <> ?").run(empreinte(sauf)) : db.prepare("DELETE FROM sessions").run();

function lireCookie(req: Request): string | null {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim() || null;
  }
  return null;
}
const estHttps = (req: Request) =>
  COOKIE_SECURE || !!(req.socket as any).encrypted || (TRUST_PROXY && String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https");
const optionsCookie = (req: Request): CookieOptions => ({ httpOnly: true, sameSite: "strict", path: "/", maxAge: GLISSANT_MS, secure: estHttps(req) });

function ouvrirSession(req: Request, res: Response) {
  purgerSessions();
  const jeton = randomBytes(32).toString("base64url"), now = Date.now();
  db.prepare("INSERT INTO sessions (token_hash, created_at, expires_at, last_seen_at, user_agent) VALUES (?, ?, ?, ?, ?)")
    .run(empreinte(jeton), iso(now), iso(now + ABSOLU_MS), iso(now), String(req.headers["user-agent"] || "").slice(0, 120));
  res.cookie(COOKIE, jeton, optionsCookie(req));
}

/** Vérifie la session du cookie ; met à jour last_seen_at. */
function sessionValide(req: Request): boolean {
  const jeton = lireCookie(req);
  if (!jeton) return false;
  const row = db.prepare("SELECT id, expires_at FROM sessions WHERE token_hash = ?").get(empreinte(jeton)) as any;
  if (!row) return false;
  const now = Date.now();
  if (Date.parse(row.expires_at) <= now) { db.prepare("DELETE FROM sessions WHERE id = ?").run(row.id); return false; }
  db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(iso(now), row.id);
  return true;
}

// ---------- Mode installation ----------
/**
 * Écoute sur le réseau sans mot de passe : seules /api/health et /api/auth/status|setup répondent, jusqu'à la création du mot de passe.
 * En écoute locale (127.0.0.1), l'appli reste ouverte sans mot de passe, comme avant.
 */
export const modeInstallation = () => !HOTE_LOCAL && !mdpConfigure();

const ALPHABET_CODE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
let codeInstallation: string | null = null;
const normaliserCode = (c: unknown) => (typeof c === "string" ? c.toUpperCase().replace(/[\s-]/g, "").slice(0, 64) : "");

/** Code d'installation aléatoire (16 caractères, 80 bits), affiché dans les journaux, valable tant qu'aucun mot de passe n'existe. */
export function nouveauCodeInstallation(): void {
  codeInstallation = Array.from(randomBytes(16), (b) => ALPHABET_CODE[b & 31]).join("");
  const lisible = codeInstallation.match(/.{4}/g)!.join("-");
  console.log(`\n=== Installation ===\nAucun mot de passe : ouvrez l'application dans un navigateur et saisissez ce code d'installation :\n\n    ${lisible}\n\nLe code reste valable jusqu'à la création du mot de passe (un nouveau code est émis à chaque démarrage).\n====================\n`);
}

/** Comparaison à temps constant (empreintes de même longueur). */
function codeCorrect(saisi: unknown): boolean {
  if (!codeInstallation) return false;
  const a = createHash("sha256").update(normaliserCode(saisi)).digest();
  const b = createHash("sha256").update(codeInstallation).digest();
  return timingSafeEqual(a, b);
}

/** 401 si un mot de passe est configuré et que la session est absente, expirée ou invalide ; en mode installation, tout est refusé. */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (modeInstallation()) return res.status(401).json({ error: "Installation à terminer : créez le mot de passe", installation: true });
  if (!mdpConfigure()) return next();
  if (!sessionValide(req)) return res.status(401).json({ error: "Authentification requise" });
  res.cookie(COOKIE, lireCookie(req)!, optionsCookie(req));
  next();
}

// ---------- Limitation des tentatives ----------
const tentatives = new Map<string, { echecs: number; jusqua: number }>();
function adresse(req: Request): string {
  const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
  return (TRUST_PROXY && xff.length ? xff[xff.length - 1] : req.socket.remoteAddress) || "inconnue";
}
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** Connexion directe depuis la machine : boucle locale sans aucun en-tête de proxy (X-Forwarded-For, Forwarded, X-Real-IP). */
const connexionLocale = (req: Request) => LOOPBACK.has(req.socket.remoteAddress || "") && !req.headers["x-forwarded-for"] && !req.headers["forwarded"] && !req.headers["x-real-ip"];

function bloque(cle: string): number {
  const t = tentatives.get(cle);
  return t && t.jusqua > Date.now() ? Math.ceil((t.jusqua - Date.now()) / 1000) : 0;
}
const TENTATIVES_MAX = 5000;
function purger() {
  const now = Date.now();
  for (const [k, t] of tentatives) if (t.jusqua > 0 && t.jusqua <= now) tentatives.delete(k);
  if (tentatives.size > TENTATIVES_MAX) for (const [k, t] of tentatives) if (t.jusqua <= now) tentatives.delete(k);
}
setInterval(purger, 10 * 60_000).unref();
function echec(cle: string, adr = "inconnue") {
  if (tentatives.size >= TENTATIVES_MAX && !tentatives.has(cle)) purger();
  const t = tentatives.get(cle) ?? { echecs: 0, jusqua: 0 };
  if (t.jusqua && t.jusqua <= Date.now()) { t.echecs = 0; t.jusqua = 0; }
  t.echecs++;
  if (t.echecs >= ESSAIS_MAX) t.jusqua = Date.now() + BLOCAGE_MS;
  tentatives.set(cle, t);
  console.warn(`Connexion refusée (${adr.slice(0, 64).replace(/[^\w.:%-]/g, "?")}) : échec ${Math.min(t.echecs, ESSAIS_MAX)}/${ESSAIS_MAX}${t.jusqua ? " (adresse bloquée 15 min)" : ""}`);
}

async function controlerMotDePasse(req: Request, res: Response, mdp: unknown): Promise<boolean> {
  const cle = adresse(req);
  const reste = bloque(cle);
  if (reste) {
    res.setHeader("Retry-After", String(reste));
    res.status(429).json({ error: `Trop de tentatives, réessayez dans ${Math.ceil(reste / 60)} min`, retryAfter: reste });
    return false;
  }
  const stocke = lireReglage("auth_password");
  const debut = Date.now();
  const ok = typeof mdp === "string" && mdp.length <= MDP_MAX && !!stocke && (await verifierHachage(mdp, stocke));
  if (ok) { tentatives.delete(cle); return true; }
  echec(cle, cle);
  await pause(Math.max(0, DELAI_ECHEC_MS - (Date.now() - debut)));
  const apres = bloque(cle);
  if (apres) {
    res.setHeader("Retry-After", String(apres));
    res.status(429).json({ error: `Trop de tentatives, réessayez dans ${Math.ceil(apres / 60)} min`, retryAfter: apres });
  } else res.status(401).json({ error: "Mot de passe incorrect" });
  return false;
}

/**
 * Code d'installation : mêmes limites que le mot de passe (par adresse). Pas de rotation sur un compteur global : 80 bits suffisent,
 * et un compteur global laisserait un tiers invalider en boucle le code lu par l'utilisateur.
 */
async function controlerCode(req: Request, res: Response, code: unknown): Promise<boolean> {
  const adr = adresse(req), cle = `installation:${adr}`;
  const refus = (s: number) => {
    res.setHeader("Retry-After", String(s));
    res.status(429).json({ error: `Trop de tentatives, réessayez dans ${Math.ceil(s / 60)} min`, retryAfter: s });
  };
  const reste = bloque(cle);
  if (reste) { refus(reste); return false; }
  if (codeCorrect(code)) { tentatives.delete(cle); return true; }
  echec(cle, adr);
  await pause(DELAI_ECHEC_MS);
  const apres = bloque(cle);
  if (apres) refus(apres); else res.status(401).json({ error: "Code d'installation incorrect" });
  return false;
}

// ---------- Routes /api/auth ----------
export const authRouter = Router();

authRouter.get("/status", (req, res) => {
  const configured = mdpConfigure();
  if (modeInstallation())
    return res.json({ configured: false, required: true, authenticated: false, installation: true, codeRequired: !AUTH_SETUP_ANYWHERE && !connexionLocale(req) });
  res.json({ configured, required: configured, authenticated: configured ? sessionValide(req) : true });
});

authRouter.post("/setup", ah(async (req, res) => {
  if (mdpConfigure()) throw new HttpError(409, "Un mot de passe existe déjà");
  if (!AUTH_SETUP_ANYWHERE && !connexionLocale(req)) {
    // Hors connexion locale : le code d'installation des journaux est exigé (le serveur écoute sur le réseau).
    if (!modeInstallation())
      throw new HttpError(403, "Le premier mot de passe doit être défini depuis l'ordinateur qui héberge Sérialis (adresse locale)");
    if (!(await controlerCode(req, res, req.body?.code))) return;
  }
  const err = verifierRegles(req.body?.password);
  if (err) throw new HttpError(400, err);
  if (!(await definirPremierMotDePasse(req.body.password))) throw new HttpError(409, "Un mot de passe existe déjà");
  codeInstallation = null;
  ouvrirSession(req, res);
  res.json({ success: true });
}));

authRouter.post("/login", ah(async (req, res) => {
  if (!mdpConfigure()) throw new HttpError(409, "Aucun mot de passe n'est défini");
  if (!(await controlerMotDePasse(req, res, req.body?.password))) return;
  ouvrirSession(req, res);
  res.json({ success: true });
}));

authRouter.use((req, res, next) => (mdpConfigure() && !sessionValide(req) ? res.status(401).json({ error: "Authentification requise" }) : next()));

authRouter.post("/logout", (req, res) => {
  const jeton = lireCookie(req);
  if (jeton) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(empreinte(jeton));
  res.clearCookie(COOKIE, { path: "/", httpOnly: true, sameSite: "strict", secure: estHttps(req) });
  res.json({ success: true });
});

/** Détruit toutes les sessions SAUF la courante (l'appareil qui demande reste connecté). */
authRouter.post("/logout-all", (req, res) => {
  detruireSessions(lireCookie(req) ?? undefined);
  res.json({ success: true });
});

authRouter.post("/password", ah(async (req, res) => {
  if (!mdpConfigure()) throw new HttpError(409, "Aucun mot de passe n'est défini");
  if (!(await controlerMotDePasse(req, res, req.body?.current))) return;
  const err = verifierRegles(req.body?.next);
  if (err) throw new HttpError(400, err);
  await definirMotDePasse(req.body.next);
  detruireSessions(lireCookie(req) ?? undefined);
  res.json({ success: true });
}));
