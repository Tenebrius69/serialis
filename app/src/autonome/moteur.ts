// Moteur « autonome » de shared/api : mêmes méthodes que le moteur serveur (src/shared/api/serveur.ts), mais répondues
// depuis IndexedDB, les sources du navigateur et le Plex de la maison. Installé UNE FOIS au démarrage par main-autonome.tsx.
//
// Chaque méthode du moteur serveur est soit COUVERTE (implémentée ici), soit MASQUÉE (écran sans objet, refus explicite),
// soit À FAIRE (refus explicite, étape ultérieure). Liste route par route : docs/ARCHITECTURE.md.

import { ApiError, enActivite, installerAutonome, signalerStatutPlex, installerMoteur, type Api, type ApiAutonome, type BibliothequePlex, type EtatAutonome, type IncrementalResult, type ResultatActualisation } from "../shared/api";
import { viderAffiches } from "./affiches";
import { apiServeur } from "../shared/api/serveur";
import { DONNEES_EVENT } from "../shared/events";
import { sectionsSeries } from "../../core/synchro-plex";
import { construireIdentification, lignesIdentification, signature } from "../../core/identification";
import { ouvrirBase, stockageIndexedDb } from "./stockage-indexeddb";
import { stockageSynchro } from "./stockage-synchro";
import { lireJeton, oublier, serveurConnecte } from "./coffre-jeton";
import { connecter, creerPin, identifiantClient, utilisateurPlex, verifierPin } from "./connexion-plex";
import { lecteurPlex, lireEtat, synchroniser, type ParamsSynchro, type ResultatSynchro } from "./synchro";
import type { FilesSources } from "./sources-navigateur";
import { confirmerLiaison, ecrireReglage, lireReglage, supprimerSerie, viderCatalogue } from "./ecriture";
import { listeSeries, lireAgenda, lireAudits, lireJournal } from "./lecture";

export const AGE_MAX_MS = 6 * 3600 * 1000;
const CLE_CHOIX = "bibliotheques_suivies", CLE_DERNIERE = "derniere_synchro";
const INDISPONIBLE = "Non disponible dans la version autonome";

/** Toute erreur du moteur devient une ApiError (message lisible, jamais d'adresse ni de jeton). */
async function sous<T>(travail: () => Promise<T>): Promise<T> {
  try { return await travail(); } catch (e) {
    if (e instanceof ApiError) throw e;
    const a = new ApiError(e instanceof Error && e.message ? e.message : "Erreur du moteur autonome");
    const st = (e as any)?.status; if (typeof st === "number") a.status = st;
    throw a;
  }
}
const refuser = () => Promise.reject(new ApiError(INDISPONIBLE));

export interface OptionsMoteur { fabrique?: IDBFactory; f?: typeof fetch; /** Essais : sources et Fribb simulés. */ files?: FilesSources; fribb?: ParamsSynchro["fribb"] }

export function creerMoteur(opt: OptionsMoteur = {}): { api: Api; autonome: ApiAutonome } {
  const f: typeof fetch = opt.f ?? ((entree, init) => fetch(entree, init));
  let basePromesse: Promise<IDBDatabase> | null = null;
  const base = () => (basePromesse ??= ouvrirBase("plexseriesplanner", opt.fabrique ?? indexedDB));
  const stockage = async () => stockageIndexedDb(await base());
  let enCours: Promise<ResultatActualisation> | null = null, annulation: AbortController | null = null;
  let derniers: ResultatSynchro | null = null;

  // ---------- Synchronisation ----------
  async function etat(): Promise<EtatAutonome> {
    const db = await base();
    const [srv, choix, derniere, reprise] = await Promise.all([serveurConnecte(db), lireReglage<string[]>(db, CLE_CHOIX), lireReglage<string>(db, CLE_DERNIERE), lireEtat(db)]);
    const age = derniere ? Date.now() - new Date(derniere).getTime() : Infinity;
    return { connecte: !!srv, serveur: srv?.nom ?? null, bibliothequesAChoisir: !!srv && !Array.isArray(choix), derniereSynchro: derniere ?? null, perimee: !(age < AGE_MAX_MS), reprise: !!reprise };
  }
  const resume = (statut: ResultatActualisation["statut"], r?: ResultatSynchro | null): ResultatActualisation =>
    ({ statut, ajoutees: r?.compteurs.added ?? 0, modifiees: r?.compteurs.modified ?? 0, retirees: r?.compteurs.removed ?? 0, echecs: r?.compteurs.failed ?? 0 });

  function actualiser(_o: { force?: boolean } = {}): Promise<ResultatActualisation> {
    if (enCours) return enCours;
    enCours = sous(() => enActivite("Synchronisation…", async (majLabel) => {
      const db = await base();
      const [srv, choix] = await Promise.all([serveurConnecte(db), lireReglage<string[]>(db, CLE_CHOIX)]);
      if (!srv) return resume("non_connecte");
      if (!Array.isArray(choix) || !choix.length) return resume("a_choisir");
      annulation = new AbortController();
      const r = await synchroniser({
        db, st: stockageIndexedDb(db), f, files: opt.files, fribb: opt.fribb, signal: annulation.signal, sectionsChoisies: choix,
        surProgression: (p) => majLabel(p.total > 1 ? `${p.libelle} (${p.fait}/${p.total})` : p.libelle),
      });
      derniers = r;
      signalerStatutPlex(r.statut === "plex_injoignable");
      window.dispatchEvent(new Event(DONNEES_EVENT));
      if (r.statut === "termine" || r.statut === "plex_injoignable") await ecrireReglage(db, CLE_DERNIERE, new Date().toISOString());
      return resume(r.statut, r);
    })).finally(() => { enCours = null; annulation = null; });
    return enCours;
  }

  async function actualiserSiPerimee(): Promise<ResultatActualisation | null> {
    const e = await etat();
    if (!e.connecte || e.bibliothequesAChoisir || !(e.perimee || e.reprise)) return null;
    return actualiser();
  }

  async function lirePlexMaison(delaiMs = 8000) {
    const db = await base(), srv = await lireJeton(db);
    if (!srv) throw new ApiError("Plex n'est pas connecté");
    return lecteurPlex(f, srv.url, srv.jeton, await identifiantClient(db), undefined, delaiMs);
  }

  const extra: ApiAutonome = {
    etat: () => sous(etat),
    bibliothequesPlex: () => sous(async (): Promise<BibliothequePlex[]> => {
      const lire = await lirePlexMaison(), data = await lire("/library/sections");
      if (!data) throw new ApiError("Plex ne répond pas : l'appareil est-il sur le Wi-Fi de la maison ?");
      const choix = (await lireReglage<string[]>(await base(), CLE_CHOIX)) ?? [];
      return sectionsSeries(data).map((s: any) => ({ key: String(s.key), title: String(s.title ?? s.key), suivie: choix.includes(String(s.key)) }));
    }),
    choisirBibliotheques: (cles) => sous(async () => {
      if (!Array.isArray(cles) || !cles.length || cles.length > 100 || cles.some((c) => typeof c !== "string" || !/^[A-Za-z0-9-]{1,40}$/.test(c))) throw new ApiError("Choisissez au moins une bibliothèque");
      await ecrireReglage(await base(), CLE_CHOIX, [...new Set(cles)]);
    }),
    actualiser, actualiserSiPerimee: () => sous(actualiserSiPerimee),
    annulerActualisation: () => annulation?.abort(),
    exporterSauvegarde: () => sous(async () => (await stockage()).exporterJson()),
    importerSauvegarde: (texte) => sous(async () => {
      if (typeof texte !== "string" || texte.length > 60_000_000) throw new ApiError("Sauvegarde trop volumineuse ou illisible");
      try { await (await stockage()).importerJson(texte); } catch (e) { throw new ApiError(e instanceof Error ? e.message : "Sauvegarde refusée"); }
      await viderAffiches();
      window.dispatchEvent(new Event(DONNEES_EVENT));
    }),
  };

  // ---------- API partagée : tout refusé par défaut, puis les routes couvertes ----------
  const defaut = Object.fromEntries(Object.keys(apiServeur).map((k) => [k, refuser])) as unknown as Api;
  const id = (n: number) => Number.isInteger(n) && n > 0;

  const api: Api = {
    ...defaut,
    // Bibliothèque
    library: () => sous(async () => listeSeries(await base())),
    deleteShow: (key) => sous(async () => { await supprimerSerie(await base(), key); }),
    resetLibrary: () => sous(async () => { await viderCatalogue(await base()); }),
    setNumbering: (sid, numbering) => sous(async () => { await (await stockage()).majSerie(sid, { numbering }); }),
    setFavorite: (sid, favorite) => sous(async () => { await (await stockage()).majSerie(sid, { favorite: favorite ? 1 : 0 }); }),
    setStreaming: (sid, url) => sous(async () => {
      if (url) { let ok = url.length <= 500; if (ok) { try { const x = new URL(url); ok = /^https?:$/.test(x.protocol) && !x.username && !x.password; } catch { ok = false; } } if (!ok) throw new ApiError("Adresse de streaming invalide (http ou https, 500 caractères au plus)"); }
      await (await stockage()).majSerie(sid, { streaming_url: url || null });
    }),
    setAgent: (sid, agent) => sous(async () => {
      const db = await base(), fiche = await stockageSynchro(db).fiche(sid);
      await (await stockage()).majSerie(sid, { preferred_agent: agent === "tvmaze" || (agent === "anilist" && fiche?.anilist_id) ? agent : null });
    }),
    // Planning
    agenda: () => sous(async () => lireAgenda(await base())),
    syncAgenda: () => sous(async () => { const r = await actualiser({ force: true }); return { syncedCount: r.ajoutees + r.modifiees, failedCount: r.echecs }; }),
    // Audit (lecture locale, sans réseau)
    audit: (o = {}) => sous(async () => {
      const sections = o.section_ids?.split(",") ?? null;
      return (await lireAudits(await base())).filter((a: any) => !sections || !a.librarySectionID || sections.includes(String(a.librarySectionID)));
    }),
    auditLast: () => sous(async () => ({ data: await lireAudits(await base()), tracker: "tvmaze" })),
    auditOne: (sid) => sous(async () => {
      if (!id(sid)) return null;
      const a = (await lireAudits(await base(), sid))[0];
      return a ? { ...a, plexOnlySeasons: await (await stockage()).saisonsSeulementPlex(sid) } : null;
    }),
    identification: () => sous(async () => construireIdentification(lignesIdentification(await (await stockage()).donneesIdentification()), () => null)),
    confirmLink: (sid, confirmed) => sous(async () => {
      const db = await base();
      if (!confirmed) { await confirmerLiaison(db, sid, null); return { success: true as const }; }
      const lignes = lignesIdentification(await stockageIndexedDb(db).donneesIdentification());
      const r = lignes.find((x) => x.id === sid);
      if (!r) throw new ApiError("Série introuvable");
      const tout = construireIdentification(lignes, () => null), it = [...tout.items, ...tout.confirmedItems].find((x) => x.id === sid);
      if (!it) throw new ApiError("Cette série n'est plus à vérifier.");
      if (it.kinds.includes("unlinked")) throw new ApiError("Série non reliée : choisissez d'abord une série du site.");
      await confirmerLiaison(db, sid, signature(r, it.kinds, it.plexOnlySeasons));
      return { success: true as const };
    }),
    // Synchronisation
    syncIncremental: () => sous(async () => {
      const t0 = Date.now(), r = await actualiser({ force: true });
      // « à choisir » : rien n'est synchronisé, l'écran propose le choix des bibliothèques (état bibliothequesAChoisir).
      if (r.statut === "non_connecte") throw new ApiError("Plex n'est pas connecté");
      return { added: r.ajoutees, modified: r.modifiees, removed: r.retirees, failed: r.echecs, unchanged: derniers?.compteurs.unchanged ?? 0, available: derniers?.compteurs.available ?? 0, seconds: Math.round((Date.now() - t0) / 1000) } satisfies IncrementalResult;
    }),
    syncRuns: () => sous(async () => lireJournal(await base())),
    progress: async () => ({}),
    // Connexion Plex (PIN, découverte, adresse locale https, jeton chiffré)
    plexPin: () => sous(async () => { const db = await base(), p = await creerPin(f, await identifiantClient(db)); return { id: p.id, code: p.code, authUrl: p.authUrl }; }),
    plexPinCheck: (pid) => sous(async () => ({ authToken: await verifierPin(f, await identifiantClient(await base()), pid) })),
    plexUser: (token) => sous(async () => utilisateurPlex(f, await identifiantClient(await base()), token)),
    plexConnect: (token, choisi) => sous(async () => {
      const db = await base(), r = await connecter(f, db, token, choisi);
      if ("choix" in r) return { choices: r.choix.map((c) => ({ id: c.id, name: c.nom })) };
      return { server: { name: r.serveur.nom, source: await stockageSynchro(db).sourcePlex(r.serveur.machineId, r.serveur.nom) } };
    }),
    plexStatus: () => sous(async () => {
      const db = await base(), srv = await serveurConnecte(db);
      return srv ? { connected: true, name: srv.nom, source: await stockageSynchro(db).sourcePlex(srv.machineId, srv.nom) } : { connected: false };
    }),
    plexDisconnect: () => sous(async () => { await oublier(await base()); await viderAffiches(); }),
    plexSections: () => sous(async () => {
      const data = await (await lirePlexMaison())("/library/sections");
      if (!data) throw new ApiError("Plex ne répond pas : l'appareil est-il sur le Wi-Fi de la maison ?");
      return sectionsSeries(data).map((s: any) => ({ key: String(s.key), title: String(s.title ?? s.key), type: "show" }));
    }),
    // Écrans sans objet : réponses neutres plutôt qu'erreurs
    authStatus: async () => ({ configured: false, authenticated: true, required: false }),
    keys: async () => [], sources: async () => [], settings: async () => ({}),
    watchStop: () => {},
  };
  return { api, autonome: extra };
}

/** Installe le moteur autonome (appelé une fois, avant l'affichage). */
export function demarrerMoteurAutonome(opt: OptionsMoteur = {}) {
  const m = creerMoteur(opt);
  installerMoteur(m.api); installerAutonome(m.autonome);
  return m;
}
