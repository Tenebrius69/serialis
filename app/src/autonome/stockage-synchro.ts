// Écritures IndexedDB propres à la synchronisation Plex de la PWA (non branché).
// RÈGLE : réseau d'abord, écriture ensuite. Chaque méthode ouvre UNE transaction faite d'écritures seulement, jamais d'attente réseau dedans.

import type { PlanSection, SerieLocale } from "../../core/synchro-plex";

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const fin = (tx: IDBTransaction): Promise<void> => new Promise((ok, ko) => {
  tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error ?? new Error("Transaction annulée"));
});
const horodatage = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const SERVICES = ["tvmaze", "betaseries", "anilist", "tmdb", "tvdb", "trakt", "imdb"];

export interface SerieAAuditer { id: number; nouvelle: boolean; item: any }

export interface StockageSynchro {
  /** Source Plex du serveur (créée au besoin, repérée par `machine_id`). */
  sourcePlex(machineId: string, nom: string): Promise<number>;
  /** Section (créée au besoin, titre mis à jour) et indication « déjà suivie » (au moins une série rattachée). */
  section(sourceId: number, cle: string, titre: string): Promise<{ id: number; suivie: boolean }>;
  /** Séries de la section, plus celles sans section (même règle que le serveur PC). */
  seriesLocales(sectionId: number): Promise<SerieLocale[]>;
  /** Applique le plan d'une section en un seul bloc ; renvoie les séries à auditer. */
  appliquerPlan(sectionId: number, plan: PlanSection): Promise<SerieAAuditer[]>;
  /** Fiche à plat d'une série, comme `getShowById` du serveur (identifiants externes en `xxx_id`, `preferred_agent`). */
  fiche(serieId: number): Promise<Record<string, any> | null>;
  /** Une série auditée avec succès : mémorise les dates Plex vues (sinon elle sera reprise à la synchro suivante). */
  marquerPlexVu(serieId: number, item: any): Promise<void>;
  /** Séries actives (non retirées) déjà connues, avec leur source : pour la synchro des dates seules. */
  seriesActives(): Promise<{ id: number; sourceId: number | null }[]>;
  /** Journal d'une synchronisation (table `sync_runs`, sans donnée sensible). */
  ouvrirJournal(sourceId: number | null, kind: string): Promise<number>;
  fermerJournal(id: number, r: { added: number; modified: number; removed: number; failed: number }): Promise<void>;
}

export function stockageSynchro(db: IDBDatabase): StockageSynchro {
  async function ecrire<T>(noms: string[], fn: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    const tx = db.transaction(noms, "readwrite"); const f = fin(tx); f.catch(() => {});
    try { const r = await fn(tx); await f; return r; } catch (e) { try { tx.abort(); } catch { /* déjà finie */ } throw e; }
  }
  async function lire<T>(noms: string[], fn: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    const tx = db.transaction(noms, "readonly"); const f = fin(tx); f.catch(() => {});
    const r = await fn(tx); await f; return r;
  }

  async function categories(tx: IDBTransaction, serieId: number, genres: any[] | undefined) {
    if (!genres?.length) return;
    const c = tx.objectStore("categories"), l = tx.objectStore("series_categories");
    for (const g of genres) {
      if (!g?.tag) continue;
      const nom = String(g.tag);
      const ex = await req(c.index("name").get(nom));
      const id = ex ? ex.id : Number(await req(c.add({ name: nom })));
      await req(l.put({ series_id: serieId, category_id: id }));
    }
  }

  return {
    sourcePlex: (machineId, nom) => ecrire(["sources"], async (tx) => {
      const s = tx.objectStore("sources");
      const toutes: any[] = await req(s.getAll());
      const ex = toutes.find((x) => x.machine_id === machineId);
      if (ex) return ex.id as number;
      const pris = new Set(toutes.map((x) => x.name));
      const nomLibre = pris.has(nom) ? `${nom} (${machineId.slice(0, 4)})` : nom;
      return Number(await req(s.add({ name: nomLibre, machine_id: machineId })));
    }),

    section: (sourceId, cle, titre) => ecrire(["sections", "series"], async (tx) => {
      const s = tx.objectStore("sections");
      const ex = await req(s.index("source_plex").get([sourceId, cle]));
      const ligne = { ...(ex ?? { source_id: sourceId, plex_key: cle, plex_updated_at: null }), title: titre, media_type: "show", last_scanned_at: horodatage() };
      const id = ex ? ex.id : Number(await req(s.add(ligne)));
      if (ex) await req(s.put(ligne));
      const suivie = (await req(tx.objectStore("series").index("section_id").count(id))) > 0;
      return { id, suivie };
    }),

    seriesLocales: (sectionId) => lire(["series"], async (tx) => {
      const s = tx.objectStore("series");
      const toutes: any[] = [...(await req(s.index("section_id").getAll(sectionId))), ...(await req(s.getAll())).filter((x: any) => x.section_id == null)];
      return toutes.map((x) => ({
        id: x.id, rating_key: String(x.rating_key), plex_updated_at: x.plex_updated_at ?? null, removed_at: x.removed_at ?? null,
        section_id: x.section_id ?? null, audited_at: x.audited_at ?? null, leaf_count: x.leaf_count ?? null,
      }));
    }),

    appliquerPlan: (sectionId, plan) => ecrire(["series", "categories", "series_categories"], async (tx) => {
      const s = tx.objectStore("series"), todo: SerieAAuditer[] = [];
      for (const it of plan.nouveaux) {
        const id = Number(await req(s.add({
          section_id: sectionId, rating_key: String(it.ratingKey), title: it.title, original_title: it.originalTitle ?? null, year: it.year ?? null,
          summary: it.summary ?? null, thumb: it.thumb ?? null, network: it.studio ?? null, first_air_date: it.originallyAvailableAt ?? null,
          status: "unknown", leaf_count: it.leafCount ?? null, added_at: horodatage(),
        })));
        await categories(tx, id, it.Genre);
        todo.push({ id, nouvelle: true, item: it });
      }
      for (const e of plan.existants) {
        const ligne = await req(s.get(e.ligne.id));
        if (!ligne) continue;
        if (e.rattacher) ligne.section_id = sectionId;
        if (e.reactiver) ligne.removed_at = null;
        await req(s.put(ligne));
        await categories(tx, ligne.id, e.item.Genre);
        if (e.reprendre) todo.push({ id: ligne.id, nouvelle: false, item: e.item });
      }
      for (const l of plan.retires) {
        const ligne = await req(s.get(l.id));
        if (ligne) await req(s.put({ ...ligne, removed_at: horodatage() }));
      }
      return todo;
    }),

    fiche: (serieId) => lire(["series", "external_ids", "sections"], async (tx) => {
      const x = await req(tx.objectStore("series").get(serieId));
      if (!x) return null;
      const f: Record<string, any> = { ...x, preferred_agent: x.preferred_tracker ?? null, last_audit_at: x.audited_at ?? null };
      for (const e of await req(tx.objectStore("external_ids").index("series_id").getAll(serieId))) {
        if (SERVICES.includes(e.service)) f[`${e.service}_id`] = e.service === "imdb" ? e.value : Number(e.value);
      }
      return f;
    }),

    marquerPlexVu: (serieId, item) => ecrire(["series"], async (tx) => {
      const s = tx.objectStore("series"), x = await req(s.get(serieId));
      if (x) await req(s.put({ ...x, plex_added_at: item.addedAt ?? null, plex_updated_at: item.updatedAt ?? null, leaf_count: item.leafCount ?? null }));
    }),

    seriesActives: () => lire(["series", "sections"], async (tx) => {
      const sections = new Map<number, number>((await req(tx.objectStore("sections").getAll())).map((x: any) => [x.id, x.source_id]));
      return (await req(tx.objectStore("series").getAll())).filter((x: any) => !x.removed_at)
        .map((x: any) => ({ id: x.id as number, sourceId: x.section_id != null ? sections.get(x.section_id) ?? null : null }));
    }),

    ouvrirJournal: (sourceId, kind) => ecrire(["sync_runs"], async (tx) =>
      Number(await req(tx.objectStore("sync_runs").add({ source_id: sourceId, kind, started_at: new Date().toISOString() })))),

    fermerJournal: (id, r) => ecrire(["sync_runs"], async (tx) => {
      const s = tx.objectStore("sync_runs"), x = await req(s.get(id));
      if (x) await req(s.put({ ...x, finished_at: new Date().toISOString(), ...r }));
    }),
  };
}
