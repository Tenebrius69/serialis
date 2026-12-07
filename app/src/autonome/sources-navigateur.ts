// Sources externes de la PWA autonome : TVMaze, AniList, Fribb par le fetch du navigateur (gratuits, sans compte, sans clé).
// La logique (requêtes, analyse, correspondance) est dans core/sources/, partagée avec le serveur PC.
// BetaSeries (clé d'API) est volontairement ABSENT : un site de dates « betaseries » retombe sur TVMaze.
// Non branché dans l'appli pour l'instant.

import type { SourcesAudit } from "../../core/audit-serie";
import type { TrackerEpisode } from "../../core/episodes";
import { ErreurSource } from "../../core/sources/erreur";
import { API_TVMAZE, cheminsTvmaze, episodesAudit, resolveShow, type SerieATrouver } from "../../core/sources/tvmaze";
import { API_ANILIST, donneesGql, fetchAnilistEpisodes, type Gql } from "../../core/sources/anilist";
import {
  URL_CORRESPONDANCE, OCTETS_MAX, parse, buildIndex, entriesFor, entryForId, type AnimeEntry, type Index, type IdsSerie,
} from "../../core/sources/animemap";
import { FileRequetes, LIMITES_SOURCES, type OptionsFile } from "./file-requetes";

export interface FilesSources { tvmaze: FileRequetes; anilist: FileRequetes; fribb: FileRequetes }
export const creerFiles = (surcharge: Partial<Record<keyof FilesSources, Partial<OptionsFile>>> = {}): FilesSources => ({
  tvmaze: new FileRequetes({ ...LIMITES_SOURCES.tvmaze, ...surcharge.tvmaze }),
  anilist: new FileRequetes({ ...LIMITES_SOURCES.anilist, ...surcharge.anilist }),
  fribb: new FileRequetes({ ...LIMITES_SOURCES.fribb, ...surcharge.fribb }),
});

/** TVMaze : JSON ou null si le site ne connaît pas la ressource (404) ; autre refus = null aussi (comme le serveur PC). */
export const lireTvmaze = (file: FileRequetes) => async (chemin: string): Promise<any | null> => {
  const res = await file.requete(`${API_TVMAZE}${chemin}`, { headers: { Accept: "application/json" } });
  return res.ok ? res.json() : null;
};

/** AniList : POST GraphQL (la file espace les appels et gère 429). */
export const gqlNavigateur = (file: FileRequetes): Gql => async (query, variables) => {
  const res = await file.requete(API_ANILIST, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new ErreurSource(502, "AniList n'a pas répondu");
  return donneesGql(await res.json());
};

/** Magasin du texte de la correspondance : IndexedDB dans la PWA, mémoire dans les essais. */
export interface MagasinFribb { lire(): Promise<{ texte: string; le: number } | null>; ecrire(texte: string, le: number): Promise<void> }

/** Magasin IndexedDB : base à part (`serialis-sources`), jamais exportée ni mise dans le dépôt ou dist. */
export function magasinFribbIndexedDb(fabrique: IDBFactory = indexedDB): MagasinFribb {
  const ouvrir = () => new Promise<IDBDatabase>((ok, ko) => {
    const r = fabrique.open("serialis-sources", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("fribb"); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  const requete = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
    const db = await ouvrir();
    try {
      return await new Promise<T>((ok, ko) => { const r = f(db.transaction("fribb", mode).objectStore("fribb")); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
    } finally { db.close(); }
  };
  return {
    lire: async () => (await requete("readonly", (s) => s.get("courant"))) ?? null,
    ecrire: async (texte, le) => { await requete("readwrite", (s) => s.put({ texte, le }, "courant")); },
  };
}

const AGE_MAX_MS = 7 * 24 * 3600 * 1000;
const REESSAI_APRES_ECHEC_MS = 10 * 60 * 1000;

/** Lecture en flux avec plafond : arrêt dès que OCTETS_MAX est dépassé. */
async function lireBorne(res: Response): Promise<string> {
  const trop = () => new ErreurSource(502, "Fribb : fichier trop volumineux");
  if (!res.body) { const t = await res.text(); if (t.length > OCTETS_MAX) throw trop(); return t; }
  const lecteur = res.body.getReader(), dec = new TextDecoder(), morceaux: string[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > OCTETS_MAX) { await lecteur.cancel().catch(() => {}); throw trop(); }
    morceaux.push(dec.decode(value, { stream: true }));
  }
  return morceaux.join("") + dec.decode();
}

/** Correspondance Fribb : téléchargée depuis sa source d'origine au premier besoin (CORS ouvert), gardée en IndexedDB, renouvelée après 7 jours. */
export function correspondanceFribb(file: FileRequetes, magasin: MagasinFribb, maintenant: () => number = Date.now) {
  let memo: Index | null = null, echecLe = 0, enCours: Promise<Index | null> | null = null;

  async function telecharger(): Promise<string> {
    const res = await file.requete(URL_CORRESPONDANCE, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new ErreurSource(502, `Fribb : HTTP ${res.status}`);
    if (Number(res.headers.get("content-length")) > OCTETS_MAX) throw new ErreurSource(502, "Fribb : fichier trop volumineux");
    const texte = await lireBorne(res);
    return texte;
  }

  async function charger(): Promise<Index | null> {
    let local: { texte: string; le: number } | null = null;
    try { local = await magasin.lire(); } catch { /* pas de cache lisible */ }
    const locale = local ? parse(local.texte) : null;
    if (locale && local && maintenant() - local.le < AGE_MAX_MS) return buildIndex(locale);
    if (!locale || maintenant() - echecLe > REESSAI_APRES_ECHEC_MS) {
      try {
        const texte = await telecharger();
        const frais = parse(texte);
        if (!frais) throw new ErreurSource(502, "Fribb : fichier invalide");
        try { await magasin.ecrire(texte, maintenant()); } catch { /* stockage plein : on garde la mémoire */ }
        echecLe = 0;
        return buildIndex(frais);
      } catch { echecLe = maintenant(); }
    }
    return locale ? buildIndex(locale) : null;
  }

  /** Index en mémoire ; null si la correspondance est absente et ne peut être téléchargée. */
  const index = async (): Promise<Index | null> => {
    if (memo) return memo;
    if (echecLe && maintenant() - echecLe < REESSAI_APRES_ECHEC_MS && !enCours) return null;
    enCours ??= charger().finally(() => { enCours = null; });
    memo = await enCours;
    return memo;
  };
  return {
    index,
    entriesFor: async (s: IdsSerie): Promise<AnimeEntry[]> => entriesFor(await index(), s),
    entryForId: async (id: number): Promise<AnimeEntry> => entryForId(await index(), id),
  };
}

export interface ParamsSourcesAudit {
  /** Lecture Plex déjà liée à l'accès de la série (jeton dans l'en-tête, jamais dans l'URL). */
  plexJson: SourcesAudit["plexJson"];
  /** Série à auditer (champs d'identification de la fiche). */
  show: SerieATrouver & IdsSerie & { anilist_id?: number | null };
  files: FilesSources;
  fribb: ReturnType<typeof correspondanceFribb>;
  /** Fiches AniList déjà enregistrées pour la série (instantané) et si la liaison est automatique. */
  fichesEnregistrees?: { auto?: boolean; entries?: AnimeEntry[] };
  /** Appelé quand l'identifiant TVMaze vient d'être trouvé (à mémoriser dans le Stockage). */
  surIdTvmaze?: (id: number) => void;
}

/** `SourcesAudit` du navigateur pour UNE série. `betaseries` n'existe pas ici : repli sur TVMaze. */
export function sourcesAuditNavigateur(p: ParamsSourcesAudit): SourcesAudit {
  const lire = lireTvmaze(p.files.tvmaze);
  const gql = gqlNavigateur(p.files.anilist);

  async function fichesAnilist(): Promise<AnimeEntry[]> {
    const saved = p.fichesEnregistrees ?? {};
    if (saved.auto) { const neuves = await p.fribb.entriesFor(p.show); if (neuves.length) return neuves; }
    if (saved.entries?.length) return saved.entries;
    return p.show.anilist_id ? [await p.fribb.entryForId(Number(p.show.anilist_id))] : [];
  }

  return {
    plexJson: p.plexJson,
    async episodesSite(tracker: string | undefined): Promise<TrackerEpisode[]> {
      if (tracker === "anilist" && p.show.anilist_id) return (await fetchAnilistEpisodes(gql, await fichesAnilist())).episodes;
      let id = p.show.tvmaze_id ?? null;
      if (!id) {
        id = (await resolveShow(p.show, lire))?.id ?? null;
        if (id) { p.show.tvmaze_id = id; p.surIdTvmaze?.(id); }
      }
      return id ? episodesAudit(await lire(cheminsTvmaze.episodes(id))) : [];
    },
  };
}
