// Adaptateur IndexedDB de l'interface `Stockage` (PWA autonome). Même contrat que server/data/stockage-sqlite.ts.
// Pas encore branché dans l'appli : aucun écran ne l'importe.
//
// RÈGLE DES TRANSACTIONS : une transaction IndexedDB se valide d'elle-même dès qu'on attend autre chose
// qu'une requête IndexedDB (fetch, setTimeout…). Donc « réseau d'abord, écriture ensuite » :
// tout appel réseau se fait AVANT `transaction()`, jamais dedans. core/audit-serie.ts la respecte
// (plexJson et episodesSite sont attendus avant `st.transaction`, qui ne contient que des écritures du Stockage).
//
// Aucun jeton ni mot de passe dans ce schéma : pas de `sessions`, pas de `server_access`.
// Le magasin `secrets` (jeton Plex chiffré, étape 5) est créé vide ici et JAMAIS exporté.

import type { Stockage, EpisodeSite, FichierExistant, SaisonPlexSeule, DonneesIdent, InfoFichier, NouvelEpisode } from "../../core/stockage";
import type { TrackerEpisode } from "../../core/episodes";
import { toType } from "../../core/episodes";
import { normalizeStatus } from "../../core/statuts";

/** Version du schéma IndexedDB (migrations dans MIGRATIONS). */
export const VERSION_BASE = 1;
/** Version du format d'export JSON. */
export const VERSION_FORMAT_EXPORT = 1;
export const NOM_FORMAT_EXPORT = "plexseriesplanner-sauvegarde";

interface DefMagasin { cle: string | string[]; auto?: boolean; index?: [string, string | string[], boolean?][] }

/** Magasins (mêmes noms que schema.ts). */
const MAGASINS: Record<string, DefMagasin> = {
  sources: { cle: "id", auto: true, index: [["name", "name", true]] },
  sections: { cle: "id", auto: true, index: [["source_plex", ["source_id", "plex_key"], true]] },
  series: { cle: "id", auto: true, index: [["section_id", "section_id"], ["rating_key", "rating_key"], ["status", "status"], ["favorite", "favorite"]] },
  external_ids: { cle: ["series_id", "service"], index: [["series_id", "series_id"], ["service_value", ["service", "value"]]] },
  categories: { cle: "id", auto: true, index: [["name", "name", true]] },
  series_categories: { cle: ["series_id", "category_id"], index: [["series_id", "series_id"]] },
  seasons: { cle: ["series_id", "season_number"], index: [["series_id", "series_id"]] },
  episodes: { cle: "id", auto: true, index: [["serie_num", ["series_id", "season_number", "episode_number"], true], ["series_id", "series_id"], ["air_date", "air_date"]] },
  episode_files: { cle: "id", auto: true, index: [["episode_id", "episode_id"]] },
  file_streams: { cle: "id", auto: true, index: [["file_id", "file_id"]] },
  sync_runs: { cle: "id", auto: true },
  link_confirmations: { cle: "series_id" },
  settings: { cle: "key" },
  animemap: { cle: "plage", index: [["tvdb", "tvdb"], ["tmdb", "tmdb"]] },
  secrets: { cle: "key" },
};
/** Magasins exclus de l'export / import (données secrètes). */
const MAGASINS_SECRETS = new Set(["secrets"]);
const MAGASINS_EXPORTES = Object.keys(MAGASINS).filter((m) => !MAGASINS_SECRETS.has(m));

/** Migrations : MIGRATIONS[n] fait passer de la version n-1 à n. Idempotentes (ne recréent pas l'existant). */
const MIGRATIONS: Record<number, (db: IDBDatabase, tx: IDBTransaction) => void> = {
  1(db, tx) {
    for (const [nom, def] of Object.entries(MAGASINS)) {
      const s = db.objectStoreNames.contains(nom) ? tx.objectStore(nom) : db.createObjectStore(nom, { keyPath: def.cle, autoIncrement: !!def.auto });
      for (const [i, chemin, unique] of def.index ?? []) if (!s.indexNames.contains(i)) s.createIndex(i, chemin, { unique: !!unique });
    }
  },
};

/** Ouvre (et migre au besoin) la base. `fabrique` permet d'injecter un IndexedDB de test. */
export function ouvrirBase(nom = "plexseriesplanner", fabrique: IDBFactory = indexedDB): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = fabrique.open(nom, VERSION_BASE);
    r.onupgradeneeded = (ev) => {
      const tx = r.transaction!;
      for (let v = ev.oldVersion + 1; v <= (ev.newVersion ?? VERSION_BASE); v++) MIGRATIONS[v]?.(r.result, tx);
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
    r.onblocked = () => ko(new Error("Base IndexedDB bloquée par un autre onglet"));
  });
}

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const fin = (tx: IDBTransaction): Promise<void> => new Promise((ok, ko) => {
  tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error ?? new Error("Transaction annulée"));
});

const ID_FIELDS: Record<string, string> = {
  tvmaze_id: "tvmaze", betaseries_id: "betaseries", anilist_id: "anilist", tmdb_id: "tmdb", tvdb_id: "tvdb", trakt_id: "trakt", imdb_id: "imdb",
};
const PLAIN_FIELDS: Record<string, string> = {
  title: "title", year: "year", thumb: "thumb", summary: "summary", original_title: "original_title",
  streaming_url: "streaming_url", favorite: "favorite", preferred_agent: "preferred_tracker", last_audit_at: "audited_at", kind: "kind", numbering: "numbering",
};
const horodatage = () => new Date().toISOString().slice(0, 19).replace("T", " ");

export interface StockageIndexedDb extends Stockage {
  /** Sauvegarde complète (JSON), sans aucun secret. */
  exporterJson(): Promise<string>;
  /** Remplace le contenu (hors secrets) par une sauvegarde ; refuse un format inconnu ou plus récent. */
  importerJson(texte: string): Promise<void>;
}

const IMPORT_OCTETS_MAX = 50_000_000, IMPORT_LIGNES_MAX = 500_000;
const CLES_INTERDITES = ["__proto__", "constructor", "prototype"];
/** Vrai si un objet (profondeur comprise) porte une clé de pollution de prototype. */
function contientCleInterdite(v: any, prof = 0): boolean {
  if (!v || typeof v !== "object" || prof > 8) return false;
  if (Array.isArray(v)) return v.some((x) => contientCleInterdite(x, prof + 1));
  return Object.keys(v).some((k) => CLES_INTERDITES.includes(k) || contientCleInterdite(v[k], prof + 1));
}

export function stockageIndexedDb(db: IDBDatabase): StockageIndexedDb {
  /** Transaction ouverte par `transaction()` ; les méthodes la rejoignent au lieu d'en ouvrir une. */
  let courante: IDBTransaction | null = null;

  async function executer<T>(noms: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    if (courante) return fn(courante);
    const tx = db.transaction(noms, mode);
    const fini = fin(tx);
    fini.catch(() => {});
    try {
      const r = await fn(tx);
      await fini;
      return r;
    } catch (e) { try { tx.abort(); } catch { /* déjà terminée */ } throw e; }
  }
  const lire = (noms: string[], fn: (tx: IDBTransaction) => Promise<any>) => executer(noms, "readonly", fn);
  const ecrire = (noms: string[], fn: (tx: IDBTransaction) => Promise<any>) => executer(noms, "readwrite", fn);
  const tous = <T = any>(tx: IDBTransaction, m: string, index?: string, cle?: IDBValidKey): Promise<T[]> =>
    req((index ? tx.objectStore(m).index(index) : tx.objectStore(m)).getAll(cle));

  async function rafraichirSaisons(tx: IDBTransaction, serieId: number) {
    const eps = (await tous(tx, "episodes", "series_id", serieId)).filter((e) => e.tracker != null);
    const par = new Map<number, any[]>();
    for (const e of eps) par.set(e.season_number, [...(par.get(e.season_number) ?? []), e]);
    const s = tx.objectStore("seasons");
    for (const [n, l] of par) {
      const dates = l.map((e) => e.air_date).filter(Boolean).sort();
      await req(s.put({ series_id: serieId, season_number: n, episode_count: l.length, premiere_date: dates[0] ?? null, end_date: dates[dates.length - 1] ?? null }));
    }
    for (const x of await tous(tx, "seasons", "series_id", serieId)) if (!par.has(x.season_number)) await req(s.delete([serieId, x.season_number]));
  }

  async function sectionId(tx: IDBTransaction, sourceId: number, plexKey: string): Promise<number> {
    const s = tx.objectStore("sections");
    const ex = await req(s.index("source_plex").get([sourceId, plexKey]));
    if (ex) return ex.id;
    return Number(await req(s.add({ source_id: sourceId, plex_key: plexKey, title: `Section ${plexKey}`, media_type: "show", last_scanned_at: null, plex_updated_at: null })));
  }

  const ligneFichier = (episodeId: number, i: InfoFichier) => ({ ...i, episode_id: episodeId });

  const stockage: StockageIndexedDb = {
    async transaction(fn) {
      if (courante) return fn();
      const tx = db.transaction(Object.keys(MAGASINS), "readwrite");
      const fini = fin(tx);
      fini.catch(() => {});
      courante = tx;
      try {
        const r = await fn();
        courante = null;
        await fini;
        return r;
      } catch (e) {
        courante = null;
        try { tx.abort(); } catch { /* déjà terminée */ }
        await fini.catch(() => {});
        throw e;
      }
    },
    async episodesSuivisHorsSaison0(serieId) {
      return lire(["episodes"], async (tx) => (await tous(tx, "episodes", "series_id", serieId))
        .filter((e) => e.season_number > 0 && e.tracker != null)
        .map((e): EpisodeSite => ({ id: e.id, season_number: e.season_number, episode_number: e.episode_number })));
    },
    async trouverEpisode(serieId, saison, numero) {
      return lire(["episodes"], async (tx) => {
        const e = await req(tx.objectStore("episodes").index("serie_num").get([serieId, saison, numero]));
        return e ? { id: e.id } : undefined;
      });
    },
    async creerEpisode(serieId, e: NouvelEpisode) {
      return ecrire(["episodes"], async (tx) => Number(await req(tx.objectStore("episodes").add({
        series_id: serieId, season_number: e.saison, episode_number: e.numero, absolute_number: null, title: e.titre, summary: null,
        runtime_min: e.dureeMin, episode_type: "regular", air_date: e.dateDiffusion, air_at_utc: null, tracker: null, tracker_episode_id: null,
      }))));
    },
    async premierFichier(episodeId) {
      return lire(["episode_files"], async (tx) => {
        const f = (await tous(tx, "episode_files", "episode_id", episodeId)).sort((a, b) => a.id - b.id)[0];
        return f ? ({ id: f.id, plex_updated_at: f.plex_updated_at ?? null, plex_rating_key: f.plex_rating_key ?? null } as FichierExistant) : undefined;
      });
    },
    async creerFichier(episodeId, info) {
      await ecrire(["episode_files"], (tx) => req(tx.objectStore("episode_files").add({ ...ligneFichier(episodeId, info), streams_read_at: null })));
    },
    async majFichier(fichierId, info) {
      await ecrire(["episode_files"], async (tx) => {
        const s = tx.objectStore("episode_files");
        const ancien = await req(s.get(fichierId));
        if (!ancien) return;
        const inchange = (ancien.plex_updated_at ?? null) === (info.plex_updated_at ?? null) && (ancien.plex_rating_key ?? null) === (info.plex_rating_key ?? null);
        await req(s.put({ ...ancien, ...info, id: fichierId, streams_read_at: inchange ? ancien.streams_read_at ?? null : null }));
      });
    },
    async fichiersDeSerie(serieId) {
      return lire(["episodes", "episode_files"], async (tx) => {
        const r: { id: number; episode_id: number }[] = [];
        for (const e of await tous(tx, "episodes", "series_id", serieId))
          for (const f of await tous(tx, "episode_files", "episode_id", e.id)) r.push({ id: f.id, episode_id: f.episode_id });
        return r;
      });
    },
    async supprimerFichier(fichierId) {
      await ecrire(["episode_files", "file_streams"], async (tx) => {
        for (const k of await req(tx.objectStore("file_streams").index("file_id").getAllKeys(fichierId))) await req(tx.objectStore("file_streams").delete(k));
        await req(tx.objectStore("episode_files").delete(fichierId));
      });
    },
    async supprimerEpisodesOrphelins(serieId) {
      await ecrire(["episodes", "episode_files"], async (tx) => {
        for (const e of await tous(tx, "episodes", "series_id", serieId)) {
          if (e.tracker != null || e.season_number <= 0) continue;
          if ((await req(tx.objectStore("episode_files").index("episode_id").count(e.id))) === 0) await req(tx.objectStore("episodes").delete(e.id));
        }
      });
    },
    async saisonsSeulementPlex(serieId) {
      return lire(["episodes", "episode_files"], async (tx) => {
        const eps = await tous(tx, "episodes", "series_id", serieId);
        const suivies = new Set(eps.filter((e) => e.tracker != null).map((e) => e.season_number));
        const fichiers = new Map<number, number>();
        for (const e of eps) {
          if (suivies.has(e.season_number)) continue;
          const n = await req(tx.objectStore("episode_files").index("episode_id").count(e.id));
          if (n) fichiers.set(e.season_number, (fichiers.get(e.season_number) ?? 0) + n);
        }
        return [...fichiers].map(([season, files]): SaisonPlexSeule => ({ season, files })).sort((a, b) => a.season - b.season);
      });
    },
    async ecrireEpisodesSite(serieId, tracker, episodes: TrackerEpisode[], opts) {
      await ecrire(["episodes", "episode_files", "seasons"], async (tx) => {
        const s = tx.objectStore("episodes");
        const garde = new Set<string>();
        for (const e of episodes) {
          const airdate = e.airdate ?? (e.airstamp ? String(e.airstamp).slice(0, 10) : null);
          const ex = await req(s.index("serie_num").get([serieId, e.season, e.number]));
          const base = ex ?? { series_id: serieId, season_number: e.season, episode_number: e.number, absolute_number: null, title: null, summary: null, runtime_min: null, tracker_episode_id: null };
          await req(s.put({
            ...base, title: e.title ?? base.title, summary: e.summary ?? base.summary, runtime_min: e.runtime ?? base.runtime_min,
            episode_type: toType(e.type), air_date: airdate, air_at_utc: e.airstamp ?? null, tracker,
            tracker_episode_id: e.trackerId != null ? String(e.trackerId) : base.tracker_episode_id,
          }));
          garde.add(`${e.season}-${e.number}`);
        }
        if (opts.prune && episodes.length) {
          for (const e of await tous(tx, "episodes", "series_id", serieId)) {
            if (e.tracker == null || garde.has(`${e.season_number}-${e.episode_number}`)) continue;
            if ((await req(tx.objectStore("episode_files").index("episode_id").count(e.id))) === 0) await req(s.delete(e.id));
          }
        }
        await rafraichirSaisons(tx, serieId);
      });
    },
    async definirSection(serieId, sourceId, plexKey) {
      if (!sourceId || !plexKey) return;
      await ecrire(["series", "sections"], async (tx) => {
        const id = await sectionId(tx, sourceId, plexKey);
        const s = tx.objectStore("series");
        const serie = await req(s.get(serieId));
        if (serie) await req(s.put({ ...serie, section_id: id }));
      });
    },
    async marquerAudite(serieId) {
      await ecrire(["series"], async (tx) => {
        const s = tx.objectStore("series");
        const serie = await req(s.get(serieId));
        if (serie) await req(s.put({ ...serie, audited_at: horodatage() }));
      });
    },
    async majSerie(serieId, champs) {
      await ecrire(["series", "external_ids"], async (tx) => {
        let f = champs;
        const ext = tx.objectStore("external_ids");
        if ("tvmaze_id" in f && !("kind" in f)) {
          const ancien = (await req(ext.get([serieId, "tvmaze"])))?.value;
          if (String(ancien ?? "") !== String(f.tvmaze_id ?? "")) f = { ...f, kind: null };
        }
        const s = tx.objectStore("series");
        const serie = await req(s.get(serieId));
        let touche = false;
        for (const [k, v] of Object.entries(f)) {
          if (ID_FIELDS[k]) { if (v != null && v !== "") await req(ext.put({ series_id: serieId, service: ID_FIELDS[k], value: String(v) })); }
          else if (k === "status" && serie) { serie.status = normalizeStatus(v); touche = true; }
          else if (PLAIN_FIELDS[k] && serie) { serie[PLAIN_FIELDS[k]] = v ?? null; touche = true; }
        }
        if (serie && touche) await req(s.put(serie));
      });
    },
    async donneesIdentification(): Promise<DonneesIdent> {
      return lire(["series", "sections", "link_confirmations", "external_ids", "series_categories", "categories", "episodes", "episode_files"], async (tx) => {
        const sections = new Map((await tous(tx, "sections")).map((x) => [x.id, x.title]));
        const confirmations = new Map((await tous(tx, "link_confirmations")).map((x) => [x.series_id, x.signature]));
        const series = (await tous(tx, "series")).filter((s) => !s.removed_at)
          .sort((a, b) => String(a.title).toLowerCase().localeCompare(String(b.title).toLowerCase()))
          .map((s) => ({
            id: s.id, rating_key: s.rating_key, title: s.title, year: s.year ?? null, thumb: s.thumb ?? null, kind: s.kind ?? null,
            section_title: s.section_id != null ? sections.get(s.section_id) ?? null : null, confirmed_sig: confirmations.get(s.id) ?? null,
          }));
        const noms = new Map((await tous(tx, "categories")).map((c) => [c.id, c.name]));
        const fichiers = new Map<number, number>();
        for (const f of await tous(tx, "episode_files")) fichiers.set(f.episode_id, (fichiers.get(f.episode_id) ?? 0) + 1);
        return {
          series,
          externes: (await tous(tx, "external_ids")).map((x) => ({ series_id: x.series_id, service: x.service, value: x.value })),
          categories: (await tous(tx, "series_categories")).map((x) => ({ series_id: x.series_id, name: noms.get(x.category_id) })).filter((x) => x.name != null),
          episodes: (await tous(tx, "episodes")).filter((e) => e.season_number > 0).map((e) => ({
            series_id: e.series_id, season_number: e.season_number, tracked: e.tracker != null, date: e.air_date ?? e.air_at_utc ?? null, files: fichiers.get(e.id) ?? 0,
          })),
        };
      });
    },
    async exporterJson() {
      return lire(MAGASINS_EXPORTES, async (tx) => {
        const magasins: Record<string, unknown[]> = {};
        for (const m of MAGASINS_EXPORTES) magasins[m] = await tous(tx, m);
        return JSON.stringify({ format: NOM_FORMAT_EXPORT, version: VERSION_FORMAT_EXPORT, schema: VERSION_BASE, exporteLe: new Date().toISOString(), magasins });
      });
    },
    async importerJson(texte) {
      if (typeof texte !== "string" || texte.length > IMPORT_OCTETS_MAX) throw new Error("Sauvegarde trop volumineuse");
      let doc: any;
      try { doc = JSON.parse(texte); } catch { throw new Error("Sauvegarde illisible (JSON invalide)"); }
      if (!doc || doc.format !== NOM_FORMAT_EXPORT || typeof doc.magasins !== "object" || doc.magasins === null) throw new Error("Ce fichier n'est pas une sauvegarde de l'application");
      if (!Number.isInteger(doc.version) || doc.version < 1) throw new Error("Version de sauvegarde invalide");
      if (doc.version > VERSION_FORMAT_EXPORT) throw new Error(`Sauvegarde trop récente (format ${doc.version}) : mettez l'application à jour`);
      for (const m of Object.keys(doc.magasins)) {
        if (!MAGASINS_EXPORTES.includes(m)) throw new Error(`Magasin inconnu ou interdit dans la sauvegarde : ${m}`);
        if (!Array.isArray(doc.magasins[m])) throw new Error(`Magasin mal formé : ${m}`);
      }
      for (const m of Object.keys(doc.magasins)) {
        if (doc.magasins[m].length > IMPORT_LIGNES_MAX) throw new Error(`Trop de lignes dans le magasin : ${m}`);
        for (const l of doc.magasins[m]) {
          if (!l || typeof l !== "object" || Array.isArray(l) || Object.getPrototypeOf(l) !== Object.prototype) throw new Error(`Ligne invalide dans le magasin : ${m}`);
          if (contientCleInterdite(l)) throw new Error(`Clé interdite dans le magasin : ${m}`);
        }
      }
      await stockage.transaction(async () => {
        const tx = courante!;
        for (const m of MAGASINS_EXPORTES) {
          const s = tx.objectStore(m);
          await req(s.clear());
          for (const ligne of doc.magasins[m] ?? []) await req(s.put(ligne));
        }
      });
    },
  };
  return stockage;
}
