import { randomUUID } from "crypto";
import { Transform, type Readable } from "stream";
import { HttpError, logError } from "../../http/http";
import { identifiantClientPlex } from "./identifiant-client";
import { db, getShowById, type Show } from "../../data/db";
import { amiFlux, amiRequete, ErreurAmi, plexFetch, plexJson, urlAmi } from "../../sources/fetch";
import { cheminLectureAmiAutorise, ratingKeyValide } from "../../../core/plex-connexion";
import { depsReseau, lectureAmiPermise, lireAmi, lirePlafondsLecture, marquerAccesPerdu, refuse, sourcePossedee } from "./raccord-amis";

/**
 * Lecteur intégré : liste des épisodes d'une série et flux vidéo HLS de Plex, relayé par Sérialis.
 * Le jeton Plex reste ici : le navigateur ne voit que /api/watch/… et n'a aucune connexion de plus à faire.
 */
export interface Episode { key: string; season: number; number: number; title: string; summary: string; duration: number; offset: number; watched: boolean }

const BASE = "/video/:/transcode/universal/";
const VIE = 10 * 60_000, MAX = 2; // une lecture sans activité est arrêtée au bout de 10 min ; 2 lectures locales au plus
const VIE_AMI = 5 * 60_000; // ami : inactivité 5 min
/** Un démarrage d'ami par 10 s (modifiable seulement par les tests). */
export const limitesLecture = { ecartDemarragesAmiMs: 10_000 };
const LISTE_MAX = 2_000_000, SEGMENT_MAX = 64_000_000;
const RESOLUTIONS = { 480: "854x480", 720: "1280x720", 1080: "1920x1080" } as const;
const TYPES_AMI = /^(?:application\/vnd\.apple\.mpegurl|application\/x-mpegurl|video\/mp2t|video\/mp4|video\/iso\.segment|audio\/[\w.+-]+|text\/vtt)\s*(?:;|$)/i;
interface Lecture {
  id: string; plex: string; url: string; token: string; params: string; vu: number;
  /** Profil ami : plafonds figés au démarrage de la séance (un changement de réglage ne vaut que pour les suivantes). */
  ami?: { sourceId: number; debut: number; octets: number; maxOctets: number; maxMs: number };
}
const lectures = new Map<string, Lecture>();
let dernierDemarrageAmi = 0;
const nbAmis = () => [...lectures.values()].filter((l) => l.ami).length;

/** Série lisible : possédée (profil local) ou d'un ami actif dont la lecture est autorisée (profil ami). */
function acces(serieId: string): Show & { server_url: string; server_token: string; ami?: { sourceId: number; machine: string } } {
  const s = /^\d+$/.test(serieId) ? getShowById(serieId) : undefined;
  if (!s) throw new HttpError(404, "Série introuvable");
  if (s.removed_at) throw new HttpError(404, "Cette série n'est plus dans Plex");
  if (!sourcePossedee(s.source_id)) {
    if (!lectureAmiPermise(s.source_id as number)) throw new HttpError(403, "Lecture non autorisée pour ce serveur");
    const machine = (db.prepare("SELECT machine_id m FROM sources WHERE id = ?").get(s.source_id) as any)?.m;
    if (!s.server_url || !s.server_token || typeof machine !== "string") throw new HttpError(409, "Accès à ce serveur partagé indisponible");
    return { ...(s as any), ami: { sourceId: s.source_id as number, machine } };
  }
  if (!s.server_url || !s.server_token) throw new HttpError(409, "Connectez-vous d'abord à Plex dans Outils");
  return s as any;
}
const numero = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export async function episodesDe(serieId: string): Promise<Episode[]> {
  const s = acces(serieId);
  if (s.ami && !ratingKeyValide(String(s.rating_key))) throw new HttpError(400, "Série invalide");
  const chemin = `/library/metadata/${encodeURIComponent(s.rating_key)}/allLeaves`;
  const d = s.ami
    ? await lireAmi(s.ami.sourceId, s.ami.machine, s.server_url, s.server_token, chemin).catch((e) => { if (e instanceof HttpError) throw e; return null; })
    : await plexJson(s.server_url, chemin, s.server_token).catch(() => null);
  if (!d) throw new HttpError(424, "Plex n'a pas répondu : vérifiez que le serveur est allumé");
  return ((d.MediaContainer?.Metadata ?? []) as any[]).filter((e) => e?.ratingKey != null && e.Media?.length).map((e) => ({
    key: String(e.ratingKey), season: numero(e.parentIndex), number: numero(e.index), title: String(e.title ?? ""), summary: String(e.summary ?? "").slice(0, 600),
    duration: numero(e.duration), offset: numero(e.viewOffset), watched: numero(e.viewCount) > 0,
  }));
}

const client = (session: string) => ({
  "X-Plex-Client-Identifier": `${identifiantClientPlex()}-lecteur`, "X-Plex-Product": "Serialis", "X-Plex-Version": "1.0", "X-Plex-Platform": "Chrome", "X-Plex-Platform-Version": "130.0",
  "X-Plex-Device": "Serialis", "X-Plex-Device-Name": "Serialis", "X-Plex-Session-Identifier": session,
});

export async function demarrer(serieId: string, episode: string): Promise<{ id: string; src: string }> {
  const s = acces(serieId);
  const ami = s.ami;
  if (ami ? !ratingKeyValide(episode) : !/^[A-Za-z0-9-]{1,40}$/.test(episode)) throw new HttpError(400, "Épisode invalide");
  const plafonds = lirePlafondsLecture();
  if (ami) {
    nettoyer();
    if (nbAmis() >= plafonds.simultanees) throw new HttpError(429, "Une lecture d'un serveur d'ami est déjà en cours : arrêtez-la d'abord");
    if (Date.now() - dernierDemarrageAmi < limitesLecture.ecartDemarragesAmiMs) throw new HttpError(429, "Patientez quelques secondes avant de relancer une lecture");
    dernierDemarrageAmi = Date.now();
  }
  const cheminMeta = `/library/metadata/${episode}`;
  const metaBrut = ami
    ? await lireAmi(ami.sourceId, ami.machine, s.server_url, s.server_token, cheminMeta).catch((e) => { if (e instanceof HttpError) throw e; return null; })
    : await plexJson(s.server_url, `/library/metadata/${encodeURIComponent(episode)}`, s.server_token).catch(() => null);
  const m = metaBrut?.MediaContainer?.Metadata?.[0];
  if (!m) throw new HttpError(424, ami ? "Le serveur de l'ami n'a pas trouvé cet épisode" : "Plex n'a pas trouvé cet épisode");
  if (String(m.grandparentRatingKey) !== String(s.rating_key)) throw new HttpError(400, "Cet épisode n'appartient pas à la série");
  const plex = randomUUID();
  const params = new URLSearchParams({
    path: cheminMeta, mediaIndex: "0", partIndex: "0", protocol: "hls", fastSeek: "1", directPlay: "0", directStream: "1", directStreamAudio: "1",
    videoQuality: "100", videoResolution: ami ? RESOLUTIONS[plafonds.qualite] : "1920x1080", maxVideoBitrate: ami ? String(plafonds.debitMb * 1000) : "20000",
    subtitles: "auto", subtitleSize: "100", audioBoost: "100", location: ami ? "wan" : "lan", session: plex, ...client(plex),
  }).toString();
  // Plex dit d'abord s'il sait préparer ce fichier ; certaines versions l'exigent avant le flux.
  const cheminDecision = `${BASE}decision?${params}`;
  const dec = ami
    ? await lireAmi(ami.sourceId, ami.machine, s.server_url, s.server_token, cheminDecision).catch((e) => { if (e instanceof HttpError) throw e; return null; })
    : await plexJson(s.server_url, cheminDecision, s.server_token).catch(() => null);
  const code = numero(dec?.MediaContainer?.generalDecisionCode);
  if (code >= 2000) throw new HttpError(424, ami ? "Le serveur de l'ami ne peut pas lire cet épisode (transcodage refusé ou indisponible)" : `Plex ne peut pas lire cet épisode (${String(dec.MediaContainer.generalDecisionText ?? code).slice(0, 120)})`);
  nettoyer();
  if (!ami) while ([...lectures.values()].filter((l) => !l.ami).length >= MAX) arreter([...lectures.values()].filter((l) => !l.ami).sort((a, b) => a.vu - b.vu)[0].id);
  // Revérification synchrone : deux démarrages dont les réponses d'ami arrivent tard ne doivent pas dépasser le plafond.
  if (ami && nbAmis() >= plafonds.simultanees) throw new HttpError(429, "Une lecture d'un serveur d'ami est déjà en cours : arrêtez-la d'abord");
  const id = randomUUID();
  lectures.set(id, {
    id, plex, url: s.server_url, token: s.server_token, params, vu: Date.now(),
    ...(ami ? { ami: { sourceId: ami.sourceId, debut: Date.now(), octets: 0, maxOctets: plafonds.goMax * 1024 ** 3, maxMs: plafonds.heures * 3_600_000 } } : {}),
  });
  return { id, src: `/api/watch/flux/${id}/start.m3u8` };
}

/** Arrêt propre (une seule fois : la lecture est retirée avant l'appel) ; chez un ami, `stop` passe par le profil ami, sans jeton dans les journaux. */
export function arreter(id: string) {
  const l = lectures.get(id);
  if (!l) return;
  lectures.delete(id);
  const echec = (e: any) => logError("Arrêt de lecture", new Error(String(e?.code || e?.name || "échec")));
  if (!l.ami) { plexFetch(l.url, `${BASE}stop?session=${l.plex}`, l.token, { timeoutMs: 5000 }).catch(echec); return; }
  const chemin = `${BASE}stop?session=${l.plex}`;
  if (!cheminLectureAmiAutorise(chemin)) return;
  const sourceId = l.ami.sourceId;
  amiRequete(urlAmi(l.url, chemin), l.token, { maxOctets: 100_000, types: /^/, timeoutMs: 5000, headers: { Accept: "*/*" } }, depsReseau)
    .catch((e) => { if (refuse(e)) marquerAccesPerdu(sourceId); echec(e); });
}
export function arreterTout() { for (const id of [...lectures.keys()]) arreter(id); }
/** Source retirée, perdue ou lecture désactivée : les lectures d'ami qui n'y ont plus droit s'arrêtent. */
export function arreterNonPermises() { for (const l of [...lectures.values()]) if (l.ami && !lectureAmiPermise(l.ami.sourceId)) arreter(l.id); }
function nettoyer() {
  const t = Date.now();
  for (const l of [...lectures.values()]) if (t - l.vu > (l.ami ? VIE_AMI : VIE) || (l.ami && t - l.ami.debut > l.ami.maxMs)) arreter(l.id);
}
setInterval(nettoyer, 60_000).unref();

export interface FluxRelais { status: number; type: string; taille: number | null; corps: Readable; fermer: () => void }

/** Chemin demandé par le lecteur → réponse du serveur (uniquement sous le flux de cette lecture). */
export async function relais(id: string, chemin: string): Promise<FluxRelais> {
  const l = lectures.get(id);
  if (!l) throw new HttpError(410, "Lecture terminée : relancez l'épisode");
  l.vu = Date.now();
  let cible: string;
  if (chemin === "start.m3u8") cible = `${BASE}start.m3u8?${l.params}`;
  else if (/^session\/[A-Za-z0-9-]{1,64}\/(?:[A-Za-z0-9_-]{1,40}\/){0,2}[A-Za-z0-9_-]{1,60}\.(?:m3u8|ts|m4s|mp4|aac|vtt)$/.test(chemin)) cible = BASE + chemin;
  else throw new HttpError(404, "Flux inconnu");
  const entetes = { Accept: "*/*", "X-Plex-Session-Identifier": l.plex, "X-Plex-Client-Identifier": `${identifiantClientPlex()}-lecteur` };
  if (!l.ami) {
    const r = await plexFetch(l.url, cible, l.token, { timeoutMs: 45000, headers: entetes });
    if (!r.ok) { r.body?.destroy?.(); throw new HttpError(r.status === 404 ? 404 : 424, "Plex n'a pas fourni la vidéo"); }
    const n = Number(r.headers.get("content-length"));
    return { status: r.status, type: String(r.headers.get("content-type") || ""), taille: Number.isFinite(n) && r.headers.get("content-length") ? n : null, corps: r.body, fermer: () => r.body?.destroy?.() };
  }
  return relaisAmi(l, cible, entetes);
}

async function relaisAmi(l: Lecture, cible: string, entetes: Record<string, string>): Promise<FluxRelais> {
  const a = l.ami!;
  if (Date.now() - a.debut > a.maxMs) { arreter(l.id); throw new HttpError(410, "Durée maximale de la séance atteinte : relancez l'épisode"); }
  if (!cheminLectureAmiAutorise(cible)) throw new HttpError(404, "Flux inconnu");
  const liste = cible.split("?")[0].endsWith(".m3u8");
  let r;
  try {
    r = await amiFlux(urlAmi(l.url, cible), l.token, { maxOctets: liste ? LISTE_MAX : SEGMENT_MAX, types: TYPES_AMI, delaiPremierOctetMs: 20_000, delaiInactiviteMs: 30_000, headers: entetes }, depsReseau);
  } catch (e) {
    const code = e instanceof ErreurAmi ? e.code : "echec";
    logError("Lecture d'ami", new Error(`source ${a.sourceId} : ${code}`));
    if (refuse(e)) { marquerAccesPerdu(a.sourceId); arreter(l.id); throw new HttpError(403, "Accès à ce serveur partagé perdu"); }
    throw new HttpError(code === "statut-404" ? 404 : 424, "Le serveur de l'ami n'a pas fourni la vidéo");
  }
  const compteur = new Transform({
    transform(c: Buffer, _e, cb) {
      a.octets += c.length;
      if (a.octets > a.maxOctets) { arreter(l.id); cb(new ErreurAmi("plafond")); } else cb(null, c);
    },
  });
  r.corps.on("error", (e) => compteur.destroy(e));
  compteur.on("close", () => r.fermer());
  r.corps.pipe(compteur);
  return { status: r.status, type: r.type, taille: r.taille, corps: compteur, fermer: () => { r.fermer(); compteur.destroy(); } };
}

/** Liste de lecture de Plex sans jeton ni adresse absolue : tout reste sous le relais de Sérialis. */
export function listePropre(texte: string, id: string): string {
  const relatif = (u: string) => {
    const p = u.replace(/^https?:\/\/[^/]+/i, "").replace(/\?.*$/, "");
    return p.startsWith(BASE) ? `/api/watch/flux/${id}/${p.slice(BASE.length)}` : p.startsWith("/") ? "" : p;
  };
  return texte.split(/\r?\n/).map((l) => (!l || l.startsWith("#") ? l.replace(/URI="([^"]*)"/g, (_m, u) => `URI="${relatif(u)}"`) : relatif(l))).join("\n");
}
