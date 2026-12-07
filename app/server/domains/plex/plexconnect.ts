import { db } from "../../data/db";
import { HttpError } from "../../http/http";
import { assertPlexUrl, originOf, plexFetch } from "../../sources/fetch";
import { plexTv } from "./plex";
import { ensureSource } from "../catalogue/catalog";
import { adressesCandidates, filtrerServeurs } from "../../../core/plex-connexion";
import { ErreurSource } from "../../../core/sources/erreur";

/**
 * Connexion par la fenêtre officielle de Plex : avec l'autorisation du compte, retrouve le serveur,
 * vérifie son identité (machineIdentifier) et enregistre l'accès. Un serveur déjà connu est mis à jour, jamais dupliqué.
 */
interface Ressource { name: string; clientIdentifier: string; accessToken?: string; provides?: string; connections?: { uri: string; local?: boolean; relay?: boolean }[] }
export interface Choix { id: string; name: string }
export type Resultat = { server: { name: string; source: number } } | { choices: Choix[] };

const DELAI = 5000, ESSAIS = 6;
/** Identité annoncée à cette adresse (route publique de Plex) : aucun jeton n'est envoyé. */
async function identite(url: string): Promise<string | null> {
  try {
    const r = await plexFetch(url, "/identity", "", { timeoutMs: DELAI });
    if (!r.ok) return null;
    const id = (await r.json() as any)?.MediaContainer?.machineIdentifier;
    return typeof id === "string" ? id : null;
  } catch { return null; }
}
/** Le serveur, déjà identifié, accepte-t-il ce jeton ? */
async function accepte(url: string, token: string): Promise<boolean> {
  try { return (await plexFetch(url, "/", token, { timeoutMs: DELAI })).ok; } catch { return false; }
}
const ressources = async (token: string): Promise<Ressource[]> => {
  const l = await plexTv("resources?includeHttps=1", token);
  try { return filtrerServeurs(l); } catch (e) { if (e instanceof ErreurSource) throw new HttpError(e.status, e.message); throw e; }
};
export const deps = { identite, accepte, ressources };

const connu = (machine: string) => db.prepare("SELECT sa.source_id, sa.url, so.name FROM sources so JOIN server_access sa ON sa.source_id = so.id WHERE so.machine_id = ? LIMIT 1").get(machine) as { source_id: number; url: string; name: string } | undefined;
const propre = (raw: string): string | null => { try { const u = assertPlexUrl(raw); return u.origin + u.pathname.replace(/\/+$/, ""); } catch { return null; } };

export async function connecter(token: string, choisi?: string, d = deps): Promise<Resultat> {
  const tous = await d.ressources(token);
  if (!tous.length) throw new HttpError(404, "Aucun serveur Plex trouvé sur ce compte");
  const dejaConnus = tous.filter((r) => connu(r.clientIdentifier));
  const cible = choisi ? tous.find((r) => r.clientIdentifier === choisi) : tous.length === 1 ? tous[0] : dejaConnus.length === 1 ? dejaConnus[0] : undefined;
  if (choisi && !cible) throw new HttpError(404, "Serveur introuvable sur ce compte");
  if (!cible) return { choices: tous.map((r) => ({ id: r.clientIdentifier, name: String(r.name || "Serveur Plex").slice(0, 80) })) };

  // Seul le jeton propre à ce serveur lui est envoyé, jamais celui du compte.
  const jeton = cible.accessToken, k = connu(cible.clientIdentifier);
  if (!jeton) throw new HttpError(424, "Plex n'a pas donné d'accès à ce serveur");
  // Adresse déjà enregistrée d'abord, puis celles de Plex : locales, distantes, relais en dernier ; jamais de HTTP hors du réseau local.
  const adresses = [k?.url, ...adressesCandidates(cible.connections).retenues]
    .map((u) => (typeof u === "string" ? propre(u) : null)).filter((u): u is string => !!u);
  let bonne: string | null = null;
  for (const u of [...new Set(adresses)].slice(0, ESSAIS)) if (await d.identite(u) === cible.clientIdentifier && await d.accepte(u, jeton)) { bonne = u; break; }
  if (!bonne) throw new HttpError(424, "Serveur Plex injoignable depuis Sérialis");
  const url = bonne;
  const source = db.transaction((): number => {
    if (k) { db.prepare("UPDATE server_access SET token = chiffrer_jeton(?), url = ? WHERE source_id = ?").run(jeton, url, k.source_id); return k.source_id; }
    const memeOrigine = (db.prepare("SELECT sa.source_id, sa.url FROM server_access sa JOIN sources so ON so.id = sa.source_id WHERE so.machine_id IS NULL").all() as any[]).find((a) => originOf(a.url) === originOf(url));
    const id = memeOrigine ? memeOrigine.source_id as number : ensureSource(url, jeton);
    if (memeOrigine) db.prepare("UPDATE server_access SET token = chiffrer_jeton(?) WHERE source_id = ?").run(jeton, id);
    db.prepare("UPDATE sources SET machine_id = ? WHERE id = ?").run(cible.clientIdentifier, id);
    return id;
  })();
  return { server: { name: k?.name || String(cible.name || "Serveur Plex").slice(0, 80), source } };
}
