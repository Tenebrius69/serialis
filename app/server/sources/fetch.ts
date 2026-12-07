import https from "https";
import dns from "dns";
import net from "net";
import http from "http";
import { Transform, type Readable } from "stream";
import fetch from "node-fetch";
import { PLEX_TLS_MODE, PLEX_ALLOWED_HOSTS, AMI_JSON_MAX, AMI_IMAGE_MAX, AMI_DELAI_MS, AMI_DELAI_IDENTITE_MS, AMI_DELAI_FEUILLES_MS } from "../config";
import { HttpError } from "../http/http";

const plexAgentStrict = new https.Agent({ rejectUnauthorized: true });
const plexAgentTolerant = new https.Agent({ rejectUnauthorized: false });

/** Adresse IP privée littérale (10/8, 172.16/12, 192.168/16, IPv6 fc00::/7) ; un nom n'est jamais retenu ici. */
function ipPriveeLitterale(h: string): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const [a, b] = [parseInt(m[1], 10), parseInt(m[2], 10)];
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return /^\[f[cd][0-9a-f]{0,2}:[0-9a-f:.]*\]$/i.test(h);
}

/** Nom manifestement local (sans point, .local, .lan, .home.arpa, .internal), jamais une adresse IP : pas de certificat public possible. */
function nomLocal(h: string): boolean {
  if (h.startsWith("[") || /^[\d.]+$/.test(h)) return false;
  return !h.includes(".") || /\.(local|lan|home\.arpa|internal)$/.test(h);
}

/**
 * Certificat auto-signé toléré pour cet hôte Plex ? Mode auto : seulement une IP privée littérale ou un nom local ;
 * *.plex.direct et les noms publics sont toujours vérifiés (certificats publics valides). Mode strict : jamais ; aucun : toujours.
 */
export function certificatTolere(hostname: string, mode = PLEX_TLS_MODE): boolean {
  if (mode !== "auto") return mode === "aucun";
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (h === "plex.direct" || h.endsWith(".plex.direct")) return false;
  return ipPriveeLitterale(h) || nomLocal(h);
}

/** Agent https d'un serveur Plex possédé (API, affiches, relais vidéo), selon la règle du certificat. */
export const plexAgentPour = (u: URL) => (certificatTolere(u.hostname) ? plexAgentTolerant : plexAgentStrict);
const tvmazeAgent = new https.Agent({ keepAlive: true, maxSockets: 10 });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Cible d'une redirection, seulement si elle reste sur la même origine https (TVMaze : /lookup/shows -> /shows/ID) ; sinon null. */
export function redirectionSure(depuis: string, location: string | null): string | null {
  try {
    const a = new URL(depuis), b = new URL(location || "", a);
    return location && a.protocol === "https:" && b.origin === a.origin && !b.username && !b.password ? b.toString() : null;
  } catch { return null; }
}

/** fetch avec délai maximal ; une redirection (3xx) n'est pas suivie : elle devient une erreur 502 (le jeton ne repart pas ailleurs), sauf `memeOrigineSure` (appels publics sans jeton). */
export async function timedFetch(url: string, options: any = {}, timeoutMs = 15000, memeOrigineSure = false): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, redirect: "manual", signal: controller.signal as any });
    if (res.status >= 300 && res.status < 400) {
      const cible = memeOrigineSure ? redirectionSure(url, res.headers.get("location")) : null;
      if (!cible) throw new HttpError(502, "Réponse inattendue du serveur distant");
      return await timedFetch(cible, options, timeoutMs); // une seule fois : la seconde redirection est refusée
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/** TVMaze : délai, relances sur 429 et erreurs réseau. */
export async function tvmazeFetch(url: string, options: any = {}, retries = 3): Promise<any> {
  try {
    const response = await timedFetch(url, {
      ...options,
      agent: url.startsWith("https") ? tvmazeAgent : undefined,
      headers: { "User-Agent": "PlexSeriesPlanner/1.0", ...options.headers },
    }, 15000, true);
    if (response.status === 429 && retries > 0) {
      const retryAfter = parseInt(response.headers.get("Retry-After") || "", 10);
      await sleep(Number.isFinite(retryAfter) ? retryAfter * 1000 : 2000);
      return tvmazeFetch(url, options, retries - 1);
    }
    return response;
  } catch (error: any) {
    const msg = String(error?.message || "");
    const transient = error?.name === "AbortError" || ["ECONNRESET", "ETIMEDOUT"].includes(error?.code) ||
      msg.includes("socket disconnected") || msg.includes("TLS connection");
    if (retries > 0 && transient) {
      await sleep(1000 * (4 - retries));
      return tvmazeFetch(url, options, retries - 1);
    }
    throw error;
  }
}

const num = (x: string) => parseInt(x, 10);

/** Adresse IPv4 interdite : boucle locale, 0.0.0.0/8, lien local (dont métadonnées cloud), multicast et réservées. Les réseaux privés RFC1918 restent permis (Plex en LAN). */
function ipv4Interdite(h: string): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (!m) return false;
  const [a, b] = [num(m[1]), num(m[2])];
  return a === 127 || a === 0 || (a === 169 && b === 254) || a >= 224 || (a === 100 && b === 100 && num(m[3]) === 100 && num(m[4]) === 200);
}

/** Adresse IPv6 interdite (hostname entre crochets, déjà normalisé par WHATWG). */
function ipv6Interdite(h: string): boolean {
  const x = h.slice(1, -1).toLowerCase();
  if (x === "::" || x === "::1") return true;
  if (/^fe[89ab]/.test(x) || /^ff/.test(x)) return true;
  const mapped = /^::ffff:(.+)$/.exec(x);
  if (mapped) {
    const v = mapped[1];
    if (v.includes(".")) return ipv4Interdite(v);
    const parts = v.split(":").map((p) => parseInt(p, 16));
    if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
      return ipv4Interdite(`${parts[0] >> 8}.${parts[0] & 255}.${parts[1] >> 8}.${parts[1] & 255}`);
    }
    return true;
  }
  return false;
}

/** Valide l'URL d'un serveur Plex (anti-SSRF) : http(s) uniquement, pas de boucle locale, lien local ni métadonnées, liste blanche facultative. */
export function assertPlexUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new HttpError(400, "URL du serveur Plex invalide"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "Seuls http et https sont autorisés");
  if (u.username || u.password) throw new HttpError(400, "Identifiants dans l'URL interdits");
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const interdit = host === "localhost" || host.endsWith(".localhost") || host === "metadata.google.internal" ||
    host === "metadata" || host.endsWith(".internal") || ipv4Interdite(host) || (host.startsWith("[") && ipv6Interdite(host));
  if (interdit) throw new HttpError(400, "Adresse interdite");
  if (PLEX_ALLOWED_HOSTS.length && !PLEX_ALLOWED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    throw new HttpError(400, "Hôte Plex non autorisé (PLEX_ALLOWED_HOSTS)");
  }
  return u;
}

/** Origine normalisée (schéma + hôte + port) d'une URL, ou null si elle est invalide. */
export function originOf(raw: string): string | null {
  try { const u = new URL(raw); return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null; } catch { return null; }
}

/** Requête vers un serveur Plex : le jeton passe dans l'en-tête, jamais dans l'URL. */
export async function plexFetch(serverUrl: string, path: string, token: string, options: any = {}) {
  const base = assertPlexUrl(serverUrl);
  const [p, q] = path.split("?");
  const url = new URL(base.origin + base.pathname.replace(/\/+$/, "") + (p.startsWith("/") ? p : `/${p}`) + (q ? `?${q}` : ""));
  return timedFetch(url.toString(), {
    ...options,
    agent: url.protocol === "https:" ? plexAgentPour(url) : undefined,
    headers: { Accept: "application/json", ...(token ? { "X-Plex-Token": token } : {}), ...options.headers },
  }, options.timeoutMs ?? 15000);
}

export async function plexJson(serverUrl: string, path: string, token: string): Promise<any | null> {
  const res = await plexFetch(serverUrl, path, token);
  return res.ok ? res.json() : null;
}

// ---------------------------------------------------------------------------
// Profil « serveur d'ami » (non possédé) : distinct, opt-in, jamais utilisé par le profil possédé ci-dessus.
// ---------------------------------------------------------------------------

/** Erreur expurgée : message fixe par code, jamais de jeton, d'hôte ni de détail réseau. */
export class ErreurAmi extends Error {
  constructor(public code: string) { super(`Serveur d'ami : échec (${code})`); this.name = "ErreurAmi"; }
}

const interdits = new net.BlockList();
for (const [r, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as [string, number][]) interdits.addSubnet(r, n, "ipv4");
for (const [r, n] of [["::", 96], ["64:ff9b::", 96], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8]] as [string, number][]) interdits.addSubnet(r, n, "ipv6");

/** Adresse IP (v4 ou v6, toute écriture) interdite pour un serveur d'ami : tout sauf l'Internet public ; toute adresse illisible est interdite. */
export function adresseAmiInterdite(ip: string): boolean {
  const v = net.isIP(ip);
  if (!v) return true;
  return interdits.check(ip.split("%")[0], v === 4 ? "ipv4" : "ipv6");
}

export interface DepsAmi {
  /** Résolution DNS (défaut : dns.lookup, toutes les adresses). */
  resoudre?: (hote: string) => Promise<string[]>;
}
export interface OptionsAmi { maxOctets: number; types: RegExp; timeoutMs: number; headers?: Record<string, string>; }

/** Réglages de test (contrôle d'adresse, autorité de certification), absents de l'API publique et refusés en production. */
let essai: { interdite?: (ip: string) => boolean; ca?: string | Buffer } = {};
export function reglagesEssaiAmi(r: { interdite?: (ip: string) => boolean; ca?: string | Buffer }): void {
  if (process.env.NODE_ENV === "production") throw new Error("Réglages de test interdits en production");
  essai = r;
}

const resoudreParDefaut = async (hote: string) => (await dns.promises.lookup(hote, { all: true })).map((a) => a.address);

type Reponse = { status: number; type: string; corps: Buffer };

/** Une tentative vers une adresse déjà validée (connexion à cette adresse, nom conservé pour SNI et certificat). */
function tentative(u: URL, hote: string, ip: string, token: string, opt: OptionsAmi, reste: number): Promise<Reponse> {
  const agent = new https.Agent({ rejectUnauthorized: true, keepAlive: false, ca: essai.ca });
  return new Promise((resolve, reject) => {
    let fini = false;
    let timer: NodeJS.Timeout | undefined;
    const fin = (e: ErreurAmi | null, v?: any) => { if (fini) return; fini = true; if (timer) clearTimeout(timer); agent.destroy(); e ? reject(e) : resolve(v); };
    let req: http.ClientRequest;
    try {
      req = https.request({
        protocol: "https:", hostname: hote, servername: net.isIP(hote) ? undefined : hote, port: u.port || 443, path: u.pathname + u.search, method: "GET", agent,
        headers: { ...opt.headers, ...(token ? { "X-Plex-Token": token } : {}) },
        lookup: ((_h: string, o: any, cb: any) => (o && o.all ? cb(null, [{ address: ip, family: net.isIP(ip) }]) : cb(null, ip, net.isIP(ip)))) as any,
      }, (res) => {
        const st = res.statusCode || 0;
        if (st >= 300 && st < 400) { fin(new ErreurAmi("redirection")); res.destroy(); return; }
        const type = String(res.headers["content-type"] || "");
        if (st < 200 || st >= 300) { fin(new ErreurAmi(`statut-${st}`)); res.destroy(); return; }
        if (!opt.types.test(type)) { fin(new ErreurAmi("type")); res.destroy(); return; }
        const declare = Number(res.headers["content-length"]);
        if (Number.isFinite(declare) && declare > opt.maxOctets) { fin(new ErreurAmi("taille")); res.destroy(); return; }
        const morceaux: Buffer[] = []; let total = 0;
        res.on("data", (c: Buffer) => {
          total += c.length;
          if (total > opt.maxOctets) { fin(new ErreurAmi("taille")); res.destroy(); } else morceaux.push(c);
        });
        res.on("end", () => fin(null, { status: st, type, corps: Buffer.concat(morceaux) }));
        res.on("error", () => fin(new ErreurAmi("lecture")));
        res.on("aborted", () => fin(new ErreurAmi("lecture")));
      });
    } catch { agent.destroy(); return reject(new ErreurAmi("requete")); }
    timer = setTimeout(() => { req.destroy(); fin(new ErreurAmi("delai")); }, reste);
    req.on("error", (e: any) => fin(new ErreurAmi(/cert|self.signed|unable to verify|altname/i.test(String(e?.message)) || String(e?.code || "").startsWith("ERR_TLS") ? "tls" : "reseau")));
    req.end();
  });
}

/** Requête GET vers un serveur d'ami : https seul, DNS contrôlé puis connexion aux adresses validées (suivante si injoignable, échéance globale), 3xx = échec, lecture en flux plafonnée. */
export async function amiRequete(url: string, token: string, opt: OptionsAmi, deps: DepsAmi = {}): Promise<Reponse> {
  let u: URL;
  try { u = new URL(url); } catch { throw new ErreurAmi("url"); }
  if (u.protocol !== "https:" || u.username || u.password) throw new ErreurAmi("https");
  const echeance = Date.now() + opt.timeoutMs;
  const interdite = essai.interdite ?? adresseAmiInterdite;
  const hote = u.hostname.replace(/^\[|\]$/g, "");
  let adresses: string[];
  try { adresses = net.isIP(hote) ? [hote] : await (deps.resoudre ?? resoudreParDefaut)(hote); } catch { throw new ErreurAmi("dns"); }
  if (!adresses.length || adresses.some(interdite)) throw new ErreurAmi("adresse");
  for (let i = 0; i < adresses.length; i++) {
    const reste = echeance - Date.now();
    if (reste <= 0) throw new ErreurAmi("delai");
    try { return await tentative(u, hote, adresses[i], token, opt, reste); }
    catch (e: any) { if (!(e instanceof ErreurAmi) || e.code !== "reseau" || i === adresses.length - 1) throw e; }
  }
  throw new ErreurAmi("reseau");
}

export interface OptionsFlux { maxOctets: number; types: RegExp; delaiPremierOctetMs: number; delaiInactiviteMs: number; headers?: Record<string, string>; }
export interface ReponseFlux { status: number; type: string; taille: number | null; corps: Readable; fermer: () => void }

/** Adresses d'un hôte d'ami, contrôlées (toute adresse interdite = refus de l'hôte entier). */
async function adressesSures(u: URL, deps: DepsAmi): Promise<{ hote: string; adresses: string[] }> {
  if (u.protocol !== "https:" || u.username || u.password) throw new ErreurAmi("https");
  const interdite = essai.interdite ?? adresseAmiInterdite;
  const hote = u.hostname.replace(/^\[|\]$/g, "");
  let adresses: string[];
  try { adresses = net.isIP(hote) ? [hote] : await (deps.resoudre ?? resoudreParDefaut)(hote); } catch { throw new ErreurAmi("dns"); }
  if (!adresses.length || adresses.some(interdite)) throw new ErreurAmi("adresse");
  return { hote, adresses };
}

/** Une tentative en flux : en-têtes contrôlés (statut, type, taille déclarée), corps plafonné, délais de premier octet et d'inactivité. */
function tentativeFlux(u: URL, hote: string, ip: string, token: string, opt: OptionsFlux): Promise<ReponseFlux> {
  const agent = new https.Agent({ rejectUnauthorized: true, keepAlive: false, ca: essai.ca });
  return new Promise((resolve, reject) => {
    let fini = false;
    let req: http.ClientRequest | undefined;
    const timer = setTimeout(() => { req?.destroy(); fin(new ErreurAmi("delai")); }, opt.delaiPremierOctetMs);
    const fin = (e: ErreurAmi | null, v?: ReponseFlux) => { if (fini) return; fini = true; clearTimeout(timer); if (e) { agent.destroy(); reject(e); } else resolve(v!); };
    try {
      req = https.request({
        protocol: "https:", hostname: hote, servername: net.isIP(hote) ? undefined : hote, port: u.port || 443, path: u.pathname + u.search, method: "GET", agent,
        headers: { ...opt.headers, ...(token ? { "X-Plex-Token": token } : {}) },
        lookup: ((_h: string, o: any, cb: any) => (o && o.all ? cb(null, [{ address: ip, family: net.isIP(ip) }]) : cb(null, ip, net.isIP(ip)))) as any,
      }, (res) => {
        const st = res.statusCode || 0;
        const refus = (c: string) => { fin(new ErreurAmi(c)); res.destroy(); };
        if (st >= 300 && st < 400) return refus("redirection");
        const type = String(res.headers["content-type"] || "");
        if (st < 200 || st >= 300) return refus(`statut-${st}`);
        if (!opt.types.test(type)) return refus("type");
        const declare = Number(res.headers["content-length"]);
        if (Number.isFinite(declare) && declare > opt.maxOctets) return refus("taille");
        let total = 0;
        const corps = new Transform({ transform(c: Buffer, _e, cb) { total += c.length; total > opt.maxOctets ? cb(new ErreurAmi("taille")) : cb(null, c); } });
        const fermer = () => { res.destroy(); corps.destroy(); agent.destroy(); };
        res.setTimeout(opt.delaiInactiviteMs, () => corps.destroy(new ErreurAmi("delai")));
        res.on("error", () => corps.destroy(new ErreurAmi("lecture")));
        res.on("aborted", () => corps.destroy(new ErreurAmi("lecture")));
        corps.on("close", fermer);
        res.pipe(corps);
        fin(null, { status: st, type, taille: Number.isFinite(declare) && res.headers["content-length"] ? declare : null, corps, fermer });
      });
    } catch { agent.destroy(); clearTimeout(timer); return reject(new ErreurAmi("requete")); }
    req.on("error", (e: any) => fin(new ErreurAmi(/cert|self.signed|unable to verify|altname/i.test(String(e?.message)) || String(e?.code || "").startsWith("ERR_TLS") ? "tls" : "reseau")));
    req.end();
  });
}

/**
 * Requête GET en FLUX vers un serveur d'ami (lecture vidéo) : mêmes protections qu'`amiRequete` (https, DNS contrôlé, IP épinglée,
 * plages interdites, 3xx refusé, type et taille plafonnés) mais sans mise en mémoire de la réponse. Jamais de `plexFetch` pour un ami.
 */
export async function amiFlux(url: string, token: string, opt: OptionsFlux, deps: DepsAmi = {}): Promise<ReponseFlux> {
  let u: URL;
  try { u = new URL(url); } catch { throw new ErreurAmi("url"); }
  const { hote, adresses } = await adressesSures(u, deps);
  for (let i = 0; i < adresses.length; i++) {
    try { return await tentativeFlux(u, hote, adresses[i], token, opt); }
    catch (e: any) { if (!(e instanceof ErreurAmi) || e.code !== "reseau" || i === adresses.length - 1) throw e; }
  }
  throw new ErreurAmi("reseau");
}

/** URL complète d'un chemin sur le serveur d'ami (exporté pour le lecteur). */
export function urlAmi(baseUrl: string, chemin: string): string { return urlComplete(baseUrl, chemin); }

function urlComplete(baseUrl: string, chemin: string): string {
  try {
    const b = new URL(baseUrl);
    return b.origin + b.pathname.replace(/\/+$/, "") + (chemin.startsWith("/") ? chemin : `/${chemin}`);
  } catch { throw new ErreurAmi("url"); }
}

/** JSON d'un serveur d'ami (5 Mo au plus ; 5 s pour /identity). */
export async function amiJson(baseUrl: string, chemin: string, token: string, deps: DepsAmi = {}): Promise<any> {
  const identite = chemin.split("?")[0].replace(/\/+$/, "") === "/identity";
  const r = await amiRequete(urlComplete(baseUrl, chemin), token, {
    maxOctets: AMI_JSON_MAX, types: /^application\/json\b/i, timeoutMs: identite ? AMI_DELAI_IDENTITE_MS : /\/allLeaves$/.test(chemin.split("?")[0]) ? AMI_DELAI_FEUILLES_MS : AMI_DELAI_MS, headers: { Accept: "application/json" },
  }, deps);
  try { return JSON.parse(r.corps.toString("utf8")); } catch { throw new ErreurAmi("json"); }
}

/** Image d'un serveur d'ami (1 Mo au plus ; jpeg, png ou webp, jamais SVG). */
export async function amiImage(baseUrl: string, chemin: string, token: string, deps: DepsAmi = {}): Promise<{ type: string; corps: Buffer }> {
  const r = await amiRequete(urlComplete(baseUrl, chemin), token, { maxOctets: AMI_IMAGE_MAX, types: /^image\/(jpeg|png|webp)\s*(;|$)/i, timeoutMs: AMI_DELAI_MS }, deps);
  return { type: r.type, corps: r.corps };
}
