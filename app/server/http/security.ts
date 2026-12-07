import type { Request, Response, NextFunction } from "express";
import { ALLOW_PRIVATE_IP_HOSTS, ALLOWED_HOSTS, IS_PROD, PORT } from "../config";

const HOTES_LOCAUX = ["localhost", "127.0.0.1", "[::1]"];

/** Sépare « hôte:port » (IPv6 entre crochets compris) ; renvoie null si la valeur est mal formée. */
function decouper(valeur: string): { hote: string; port: string } | null {
  if (!valeur || /[\s/\\@?#]/.test(valeur)) return null;
  try {
    const u = new URL(`http://${valeur}`);
    return { hote: u.hostname.toLowerCase(), port: u.port };
  } catch { return null; }
}

/**
 * Adresse IP privée LITTÉRALE (10/8, 172.16/12, 192.168/16, IPv6 fc00::/7). Un nom n'est jamais accepté ici :
 * le DNS rebinding passe par un nom, pas par une adresse saisie. Le port est libre (port publié par Docker).
 */
export function ipPriveeLitterale(hote: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hote);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return /^\[f[cd][0-9a-f]{0,2}:[0-9a-f:.]*\]$/i.test(hote);
}

/**
 * Un hôte (avec ou sans port) est autorisé s'il est local, listé dans ALLOWED_HOSTS (nom seul = port d'écoute ou aucun port),
 * ou, pour l'en-tête Host seulement, une adresse IP privée littérale (ALLOW_PRIVATE_IP_HOSTS).
 */
export function hoteAutorise(valeur: string | undefined, ipPrivees = false): boolean {
  const h = decouper(valeur || "");
  if (!h) return false;
  const portOk = (p: string) => !p || p === String(PORT);
  // En-tête Host : adresse locale littérale sur tout port (port publié par Docker différent du port d'écoute).
  if (HOTES_LOCAUX.includes(h.hote) && (ipPrivees || portOk(h.port))) return true;
  if (ipPrivees && ALLOW_PRIVATE_IP_HOSTS && ipPriveeLitterale(h.hote)) return true;
  return hoteListe(valeur || "");
}

/** Hôte (avec ou sans port) listé dans ALLOWED_HOSTS (nom seul = port d'écoute ou aucun port). */
function hoteListe(valeur: string): boolean {
  const h = decouper(valeur);
  if (!h) return false;
  return ALLOWED_HOSTS.some((e) => {
    const x = decouper(e);
    if (!x) return false;
    return x.hote === h.hote && (x.port ? x.port === h.port : !h.port || h.port === String(PORT));
  });
}

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:", "media-src 'self' blob:", "frame-src https://www.youtube-nocookie.com",
  "connect-src 'self'", "font-src 'self' data:", "manifest-src 'self'", "worker-src 'self'",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");
// En développement, Vite injecte un script en ligne et une connexion ws : la CSP stricte ne vaut qu'avec dist.
const CSP_EN_VIGUEUR = IS_PROD ? CSP : "frame-ancestors 'none'";

const SURES = new Set(["GET", "HEAD", "OPTIONS"]);

/** Anti-DNS-rebinding et anti-CSRF : Host autorisé, Origin cohérent sur les écritures, JSON obligatoire. */
export function securite(req: Request, res: Response, next: NextFunction) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  // Sérialis ne peut être affiché dans le cadre d'un autre site.
  res.setHeader("Content-Security-Policy", CSP_EN_VIGUEUR);
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (req.path.startsWith("/api")) res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  const refuser = (code: number, msg: string) => res.status(code).json({ error: msg });

  const host = req.headers.host;
  if (!hoteAutorise(host, true)) return refuser(403, "Hôte non autorisé (ajoutez-le à ALLOWED_HOSTS)");
  if (SURES.has(req.method)) return next();

  const origin = req.headers.origin;
  if (origin !== undefined) {
    // Origin admis : égalité stricte avec Host, ou entrée explicite d'ALLOWED_HOSTS. Plus de règle « local + port interne »
    // (une autre appli sur localhost:3000, même site pour le cookie, pourrait sinon écrire ici).
    const sansSchema = /^https?:\/\//i.test(String(origin)) ? String(origin).replace(/^https?:\/\//i, "") : "";
    const o = decouper(sansSchema);
    const memeHote = !!o && (sansSchema.toLowerCase() === String(host).toLowerCase() || hoteListe(sansSchema));
    if (!memeHote) return refuser(403, "Origine non autorisée");
  } else if (req.headers["sec-fetch-site"] === "cross-site") {
    return refuser(403, "Origine non autorisée");
  }

  if (req.method !== "DELETE") {
    const type = String(req.headers["content-type"] || "").toLowerCase();
    if (!/^application\/json(\s*;|$)/.test(type)) return refuser(415, "Content-Type application/json requis");
  }
  next();
}
