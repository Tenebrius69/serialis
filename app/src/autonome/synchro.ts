// Synchronisation de la PWA autonome (non branchée) : bibliothèque Plex, puis dates des épisodes, avec journal et reprise.
//
// Déroulement : 1) Plex répond-il (adresse locale gardée) ? sinon seules les dates des séries connues sont synchronisées
// (état « plex_injoignable ») ; 2) lecture des sections et des séries, plan par section (core/synchro-plex.ts), écriture
// en un bloc ; 3) audit de chaque série à reprendre par `auditerSerie`, en lots de 6 ; 4) fin.
// Règle : réseau d'abord, écriture ensuite (jamais d'attente réseau dans une transaction IndexedDB).
// Journal et reprise : l'état (étape, série à auditer, dernière traitée, erreurs) est écrit dans `settings.sync_etat` après chaque
// lot ; une coupure ou la fermeture de l'onglet laisse la synchro reprendre où elle s'était arrêtée. Aucun jeton ni adresse dans l'état.
// Annulation : `AbortSignal` vérifié avant chaque lot et passé aux lectures Plex ; le lot en cours se termine, puis l'état est gardé.

import { auditerSerie, choisirSite } from "../../core/audit-serie";
import { cheminSection, elementsSection, planifierSection, sectionsSeries } from "../../core/synchro-plex";
import type { Stockage } from "../../core/stockage";
import { lireJeton } from "./coffre-jeton";
import { stockageSynchro, type StockageSynchro } from "./stockage-synchro";
import { sourcesAuditNavigateur, correspondanceFribb, creerFiles, magasinFribbIndexedDb, type FilesSources } from "./sources-navigateur";
import { identifiantClient } from "./connexion-plex";

export const TAILLE_LOT = 6;
const CLE_ETAT = "sync_etat";
const ERREURS_MAX = 50;

export type Etape = "plex" | "audit" | "dates" | "termine";
export type StatutSynchro = "termine" | "annule" | "plex_injoignable" | "non_connecte";

export interface Compteurs { added: number; modified: number; removed: number; failed: number; unchanged: number; available: number }
export interface TacheSynchro { id: number; nouvelle: boolean; vu: { addedAt?: number; updatedAt?: number; leafCount?: number } | null }

/** État gardé dans IndexedDB pour reprendre. */
export interface EtatSynchro {
  version: 1; debut: string; mode: "complet" | "dates_seules"; etape: Etape;
  sourceId: number | null; journalId: number | null;
  aFaire: TacheSynchro[]; fait: number; derniere: number | null;
  erreurs: { serie: number | null; code: string }[]; compteurs: Compteurs;
}

export interface ResultatSynchro { statut: StatutSynchro; mode: "complet" | "dates_seules"; reprise: boolean; compteurs: Compteurs; erreurs: EtatSynchro["erreurs"]; fait: number; total: number }
export interface Progression { fait: number; total: number; libelle: string }

export interface ParamsSynchro {
  db: IDBDatabase;
  st: Stockage;
  /** Fetch du navigateur (simulé dans les essais). */
  f?: typeof fetch;
  signal?: AbortSignal;
  surProgression?: (p: Progression) => void;
  /** Site de dates par défaut (`tvmaze` ou `anilist`). */
  tracker?: string;
  files?: FilesSources;
  fribb?: ReturnType<typeof correspondanceFribb>;
  /** Délai de la vérification de l'adresse Plex et d'une lecture Plex. */
  delaiSondeMs?: number; delaiLectureMs?: number;
  /** Ajoute aussi les séries d'une section pas encore suivie (vrai par défaut : première synchro de la PWA). */
  ajouterSectionsNouvelles?: boolean;
  /** Clés des bibliothèques de séries choisies par le propriétaire (première connexion) ; absent = toutes (essais). Les autres sont ignorées. */
  sectionsChoisies?: string[];
  /** Repart de zéro même s'il existe un état à reprendre. */
  repartir?: boolean;
  /** Pause entre deux lots (essais : aucune). */
  taille?: number;
}

const compteursVides = (): Compteurs => ({ added: 0, modified: 0, removed: 0, failed: 0, unchanged: 0, available: 0 });
/** Message d'erreur sans adresse : une erreur réseau cite l'URL, qu'on ne journalise jamais. */
const codeErreur = (e: unknown) => String((e as any)?.code || (e as any)?.name || "erreur").slice(0, 40);
const annulee = (s?: AbortSignal) => !!s?.aborted;

// ---------- État ----------
const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const finTx = (tx: IDBTransaction) => new Promise<void>((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });

export async function lireEtat(db: IDBDatabase): Promise<EtatSynchro | null> {
  const l = await req(db.transaction("settings").objectStore("settings").get(CLE_ETAT));
  return l?.value?.version === 1 && l.value.etape !== "termine" ? (l.value as EtatSynchro) : null;
}
async function ecrireEtat(db: IDBDatabase, e: EtatSynchro | null) {
  const tx = db.transaction("settings", "readwrite"), f = finTx(tx);
  if (e) tx.objectStore("settings").put({ key: CLE_ETAT, value: e }); else tx.objectStore("settings").delete(CLE_ETAT);
  await f;
}

// ---------- Lecture Plex ----------
export function lecteurPlex(f: typeof fetch, url: string, jeton: string, clientId: string, signal: AbortSignal | undefined, delaiMs: number) {
  const base = url.replace(/\/+$/, "");
  /** JSON ou null (Plex ne répond pas, refus, délai dépassé, annulation). Le jeton ne circule que dans l'en-tête. */
  return async (chemin: string): Promise<any | null> => {
    if (annulee(signal)) return null;
    const c = new AbortController(), t = setTimeout(() => c.abort(), delaiMs), arret = () => c.abort();
    signal?.addEventListener("abort", arret);
    try {
      const r = await f(`${base}${chemin}`, { headers: { Accept: "application/json", "X-Plex-Token": jeton, "X-Plex-Client-Identifier": clientId, "X-Plex-Product": "Serialis" }, signal: c.signal, credentials: "omit", redirect: "error" });
      return r.ok ? await r.json() : null;
    } catch { return null; } finally { clearTimeout(t); signal?.removeEventListener("abort", arret); }
  };
}

// ---------- Synchronisation ----------
export async function synchroniser(p: ParamsSynchro): Promise<ResultatSynchro> {
  const { db, signal } = p, f = p.f ?? fetch.bind(globalThis), sy = stockageSynchro(db), st = p.st;
  const progression = (fait: number, total: number, libelle: string) => p.surProgression?.({ fait, total, libelle });
  let etat = p.repartir ? null : await lireEtat(db);
  const reprise = !!etat;

  const serveur = await lireJeton(db);
  if (!serveur && !etat) return { statut: "non_connecte", mode: "complet", reprise: false, compteurs: compteursVides(), erreurs: [], fait: 0, total: 0 };
  const clientId = await identifiantClient(db);
  const lirePlex = serveur ? lecteurPlex(f, serveur.url, serveur.jeton, clientId, signal, p.delaiLectureMs ?? 20000) : async () => null;

  // Plex répond-il ? (un état à reprendre en mode « dates seules » ne re-sonde pas)
  let joignable = false;
  if (!etat || etat.mode === "complet") {
    progression(0, 1, "Recherche du serveur Plex");
    const sonde = serveur ? lecteurPlex(f, serveur.url, serveur.jeton, clientId, signal, p.delaiSondeMs ?? 3000) : async () => null;
    joignable = !!(await sonde("/")) && !annulee(signal);
    if (annulee(signal)) return { statut: "annule", mode: etat?.mode ?? "complet", reprise, compteurs: etat?.compteurs ?? compteursVides(), erreurs: etat?.erreurs ?? [], fait: etat?.fait ?? 0, total: etat?.aFaire.length ?? 0 };
  }

  if (!etat) {
    etat = {
      version: 1, debut: new Date().toISOString(), mode: joignable ? "complet" : "dates_seules", etape: joignable ? "plex" : "dates",
      sourceId: null, journalId: null, aFaire: [], fait: 0, derniere: null, erreurs: [], compteurs: compteursVides(),
    };
  } else if (etat.mode === "complet" && !joignable) {
    // Reprise impossible hors de la maison : on poursuit avec les dates des séries connues.
    etat = { ...etat, mode: "dates_seules", etape: "dates", aFaire: [], fait: 0, derniere: null };
  }
  const e = etat;

  function resultat(statut: StatutSynchro): ResultatSynchro {
    return { statut, mode: e?.mode ?? "complet", reprise, compteurs: e?.compteurs ?? compteursVides(), erreurs: e?.erreurs ?? [], fait: e?.fait ?? 0, total: e?.aFaire.length ?? 0 };
  }
  const erreur = (serie: number | null, ex: unknown) => { e.compteurs.failed++; if (e.erreurs.length < ERREURS_MAX) e.erreurs.push({ serie, code: codeErreur(ex) }); };
  const garder = () => ecrireEtat(db, e);

  if (e.mode === "complet" && serveur) {
    if (e.sourceId == null) e.sourceId = await sy.sourcePlex(serveur.machineId, serveur.nom);
    if (e.journalId == null) e.journalId = await sy.ouvrirJournal(e.sourceId, "incremental");
    // Étape Plex : sections, séries, plan, écriture.
    if (e.etape === "plex") {
      const sections = sectionsSeries(await lirePlex("/library/sections")).filter((x: any) => !p.sectionsChoisies || p.sectionsChoisies.includes(String(x.key)));
      if (!sections.length && annulee(signal)) return resultat("annule");
      if (!sections.length) {
        // Plex a répondu à la sonde mais pas à la liste : on traite comme injoignable, sans retirer aucune série.
        e.mode = "dates_seules"; e.etape = "dates"; e.aFaire = [];
      } else {
        let n = 0;
        for (const s of sections) {
          if (annulee(signal)) { await garder(); return resultat("annule"); }
          progression(n++, sections.length, `Lecture de « ${s.title} »`);
          const data = await lirePlex(cheminSection(s.key));
          if (!data) { e.compteurs.failed++; continue; }
          const sec = await sy.section(e.sourceId, String(s.key), s.title);
          const plan = planifierSection(elementsSection(data), await sy.seriesLocales(sec.id), sec.id, { addNew: true, suivie: sec.suivie || (p.ajouterSectionsNouvelles ?? true) });
          e.compteurs.available += plan.disponibles; e.compteurs.unchanged += plan.inchanges; e.compteurs.removed += plan.retires.length;
          for (const t of await sy.appliquerPlan(sec.id, plan)) {
            e.aFaire.push({ id: t.id, nouvelle: t.nouvelle, vu: { addedAt: t.item.addedAt, updatedAt: t.item.updatedAt, leafCount: t.item.leafCount } });
          }
        }
        e.etape = "audit"; e.fait = 0; e.derniere = null;
      }
      await garder();
    }
  }

  if (e.etape === "audit" || e.etape === "dates") {
    const complet = e.mode === "complet";
    if (!complet && e.etape === "dates" && !e.aFaire.length && e.fait === 0) {
      e.aFaire = (await sy.seriesActives()).map((s) => ({ id: s.id, nouvelle: false, vu: null }));
      await garder();
    }
    const files = p.files ?? creerFiles(), fribb = p.fribb ?? correspondanceFribb(files.fribb, magasinFribbIndexedDb());
    const tracker = p.tracker ?? "tvmaze", taille = p.taille ?? TAILLE_LOT;
    const libelle = complet ? "Contrôle des séries" : "Dates des épisodes (Plex injoignable)";

    async function traiter(t: TacheSynchro) {
      try {
        const show = await sy.fiche(t.id);
        if (!show) return;
        const src = sourcesAuditNavigateur({
          plexJson: complet ? lirePlex : async () => null, show: show as any, files, fribb,
          surIdTvmaze: (id) => { void st.majSerie(t.id, { tvmaze_id: id }).catch(() => {}); },
        });
        if (complet) {
          const r = await auditerSerie(st, src, show, e.sourceId, tracker, null, true, { urlAffiche: () => null });
          if (!r) { erreur(t.id, { code: "plex" }); return; }
          if (t.vu) await sy.marquerPlexVu(t.id, t.vu);
          t.nouvelle ? e.compteurs.added++ : e.compteurs.modified++;
        } else {
          const { wanted, nom } = choisirSite(show, tracker, null);
          const eps = await src.episodesSite(wanted);
          if (eps.length) await st.ecrireEpisodesSite(t.id, nom, eps, { prune: false });
          e.compteurs.modified++;
        }
      } catch (ex) { erreur(t.id, ex); }
    }

    while (e.fait < e.aFaire.length) {
      progression(e.fait, e.aFaire.length, libelle);
      if (annulee(signal)) { await garder(); return resultat("annule"); }
      const lot = e.aFaire.slice(e.fait, e.fait + taille);
      // Une série après l'autre : les files TVMaze / AniList espacent déjà les appels, et l'adaptateur IndexedDB n'a qu'une transaction courante (des audits concurrents se bloqueraient).
      for (const t of lot) {
        if (annulee(signal)) break;
        await traiter(t);
        e.fait++; e.derniere = t.id;
      }
      await garder();
    }
    progression(e.aFaire.length, e.aFaire.length, libelle);
  }

  if (e.journalId != null) await sy.fermerJournal(e.journalId, { added: e.compteurs.added, modified: e.compteurs.modified, removed: e.compteurs.removed, failed: e.compteurs.failed });
  const statut: StatutSynchro = e.mode === "complet" ? "termine" : "plex_injoignable";
  const res = resultat(statut);
  await ecrireEtat(db, null);
  return res;
}
