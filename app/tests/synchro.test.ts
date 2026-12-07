// Tests sans réseau : fetch simulé (Plex, TVMaze), fake-indexeddb. Lancement : npx tsx --test tests/synchro.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

let fabrique: IDBFactory | null = null;
try { fabrique = new ((await import("fake-indexeddb" as string)).IDBFactory)(); } catch { /* absent */ }
const opts = { skip: fabrique ? false : "fake-indexeddb non installé" };

const { ouvrirBase, stockageIndexedDb } = await import("../src/autonome/stockage-indexeddb");
const { garderJeton } = await import("../src/autonome/coffre-jeton");
const { synchroniser, lireEtat } = await import("../src/autonome/synchro");
const { creerFiles } = await import("../src/autonome/sources-navigateur");

const JETON = "jeton-de-test-0123456789", PLEX = "https://plex.test:32400";
const SERIES: Record<string, { titre: string; maj: number }> = { "1": { titre: "Alpha", maj: 10 }, "2": { titre: "Bravo", maj: 20 }, "3": { titre: "Charlie", maj: 30 }, "4": { titre: "Delta", maj: 40 } };

/** Plex et TVMaze figés. `lib` = clés présentes dans la section, `plexEnPanne` coupe Plex. */
function monde(lib: string[]) {
  const etat = { lib, plexEnPanne: false, nbEpisodesSite: 1, appels: [] as string[] };
  const f: typeof fetch = (async (url: any, init: any) => {
    const u = String(url); etat.appels.push(u);
    if (u.startsWith(PLEX)) {
      if (etat.plexEnPanne) throw new TypeError("réseau");
      if (init?.headers?.["X-Plex-Token"] !== JETON) return new Response("{}", { status: 401 });
      const c = u.slice(PLEX.length);
      if (c === "/") return Response.json({ MediaContainer: {} });
      if (c === "/library/sections") return Response.json({ MediaContainer: { Directory: [{ key: "1", title: "Séries", type: "show" }, { key: "9", title: "Films", type: "movie" }] } });
      if (c === "/library/sections/1/all") return Response.json({ MediaContainer: { Metadata: etat.lib.map((k) => ({ ratingKey: k, title: SERIES[k].titre, year: 2020, updatedAt: SERIES[k].maj, addedAt: 1, leafCount: 1, Genre: [{ tag: "Drame" }] })) } });
      const m = c.match(/^\/library\/metadata\/(\d+)(\/allLeaves)?$/);
      if (m && !m[2]) return Response.json({ MediaContainer: { Metadata: [{ ratingKey: m[1], title: SERIES[m[1]].titre, year: 2020, librarySectionID: 1, Guid: [{ id: `tvdb://${1000 + Number(m[1])}` }] }] } });
      if (m) return Response.json({ MediaContainer: { librarySectionID: 1, Metadata: [{ ratingKey: m[1] + "01", parentIndex: 1, index: 1, title: "Pilote", originallyAvailableAt: "2020-01-01", duration: 1800000, Media: [{ Part: [{ file: "/x/a.mkv", size: 1 }] }] }] } });
      return new Response("{}", { status: 404 });
    }
    if (u.includes("/lookup/shows?thetvdb=")) return Response.json({ id: 5000 + Number(u.split("=")[1]) - 1000, name: "x" });
    const e = u.match(/\/shows\/(\d+)\/episodes/);
    if (e) return Response.json(Array.from({ length: etat.nbEpisodesSite }, (_, i) => ({ id: i + 1, name: `Ep ${i + 1}`, season: 1, number: i + 1, airdate: `2020-01-0${i + 1}`, airstamp: null, type: "regular" })));
    return new Response("[]", { status: 404 });
  }) as any;
  return { etat, f };
}
const files = () => creerFiles({ tvmaze: { ecartMs: 0, fetch: undefined }, anilist: { ecartMs: 0 }, fribb: { ecartMs: 0 } });
let n = 0;
async function preparer(f: typeof fetch) {
  const db = await ouvrirBase(`synchro${++n}`, fabrique!);
  await garderJeton(db, JETON, { machineId: "M1", url: PLEX, nom: "Salon" });
  const tous = <T = any>(m: string) => new Promise<T[]>((ok) => { const r = db.transaction(m).objectStore(m).getAll(); r.onsuccess = () => ok(r.result); });
  const fl = files();
  const base = { db, st: stockageIndexedDb(db), f, files: fl, fribb: { entriesFor: async () => [], entryForId: async () => { throw new Error("non"); } } as any, delaiSondeMs: 500, delaiLectureMs: 500 };
  return { db, tous, base };
}
// Les files TVMaze doivent utiliser le fetch simulé.
const filesAvec = (f: typeof fetch) => creerFiles({ tvmaze: { ecartMs: 0, fetch: f }, anilist: { ecartMs: 0, fetch: f }, fribb: { ecartMs: 0, fetch: f } });

test("synchro complète : 3 séries, puis une retirée, une modifiée, une inchangée", opts, async () => {
  const w = monde(["1", "2", "3"]);
  const { tous, base } = await preparer(w.f); base.files = filesAvec(w.f);
  const progres: string[] = [];
  const r1 = await synchroniser({ ...base, surProgression: (p) => progres.push(`${p.fait}/${p.total} ${p.libelle}`), taille: 2 });
  assert.equal(r1.statut, "termine"); assert.equal(r1.compteurs.added, 3);
  assert.equal((await tous("series")).length, 3);
  assert.equal((await tous("episodes")).length, 3);
  assert.ok((await tous("series")).every((s) => s.audited_at && s.plex_updated_at && s.section_id));
  assert.ok(progres.some((p) => p.startsWith("2/3 Contrôle")));
  assert.equal(await lireEtat(base.db), null);
  assert.equal((await tous("sync_runs")).length, 1);
  assert.ok(!JSON.stringify(await tous("settings")).includes(JETON));

  w.etat.lib = ["1", "2"]; SERIES["2"].maj = 21; w.etat.appels.length = 0;
  const r2 = await synchroniser({ ...base });
  assert.deepEqual([r2.compteurs.removed, r2.compteurs.modified, r2.compteurs.unchanged, r2.compteurs.added], [1, 1, 1, 0]);
  const s = await tous("series");
  assert.ok(s.find((x) => x.rating_key === "3").removed_at);
  assert.ok(!s.find((x) => x.rating_key === "1").removed_at);
  assert.equal(w.etat.appels.filter((u) => u.endsWith("/allLeaves")).length, 1);
  SERIES["2"].maj = 20;
});

test("reprise : annulation au milieu, puis reprise sans refaire les séries traitées", opts, async () => {
  const w = monde(["1", "2", "3", "4"]);
  const { base } = await preparer(w.f); base.files = filesAvec(w.f);
  const ctrl = new AbortController();
  const r1 = await synchroniser({ ...base, taille: 2, signal: ctrl.signal, surProgression: (p) => { if (p.fait === 2 && p.total === 4) ctrl.abort(); } });
  assert.equal(r1.statut, "annule"); assert.equal(r1.fait, 2);
  const etat = await lireEtat(base.db);
  assert.equal(etat?.fait, 2); assert.equal(etat?.aFaire.length, 4); assert.ok(etat?.derniere);
  const avant = w.etat.appels.filter((u) => u.endsWith("/allLeaves")).length;
  const r2 = await synchroniser({ ...base, taille: 2 });
  assert.equal(r2.statut, "termine"); assert.equal(r2.reprise, true); assert.equal(r2.compteurs.added, 4);
  assert.equal(w.etat.appels.filter((u) => u.endsWith("/allLeaves")).length - avant, 2);
  assert.equal(await lireEtat(base.db), null);
});

test("Plex injoignable : seules les dates des séries connues, rien n'est retiré", opts, async () => {
  const w = monde(["1", "2"]);
  const { tous, base } = await preparer(w.f); base.files = filesAvec(w.f);
  await synchroniser({ ...base  });
  assert.equal((await tous("episodes")).length, 2);
  w.etat.plexEnPanne = true; w.etat.nbEpisodesSite = 2; w.etat.lib = []; w.etat.appels.length = 0;
  const r = await synchroniser({ ...base });
  assert.equal(r.statut, "plex_injoignable"); assert.equal(r.mode, "dates_seules");
  assert.equal((await tous("episodes")).length, 4);
  assert.ok((await tous("series")).every((s) => !s.removed_at));
  assert.ok(w.etat.appels.some((u) => u.includes("/episodes")));
  assert.equal(await lireEtat(base.db), null);
});
