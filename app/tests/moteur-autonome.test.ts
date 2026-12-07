// Moteur autonome de shared/api, sans réseau : Plex et TVMaze simulés, fake-indexeddb.
// Lancement : npx tsx --test tests/moteur-autonome.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

let fabrique: IDBFactory | null = null;
try { fabrique = new ((await import("fake-indexeddb" as string)).IDBFactory)(); } catch { /* absent */ }
const opts = { skip: fabrique ? false : "fake-indexeddb non installé" };
(globalThis as any).window ??= new EventTarget();

const { creerMoteur } = await import("../src/autonome/moteur");
const { ouvrirBase } = await import("../src/autonome/stockage-indexeddb");
const { garderJeton } = await import("../src/autonome/coffre-jeton");
const { creerFiles } = await import("../src/autonome/sources-navigateur");
const { ApiError } = await import("../src/shared/api/client");

const JETON = "jeton-de-test-0123456789", PLEX = "https://plex.test:32400";
const f: typeof fetch = (async (url: any, init: any) => {
  const u = String(url);
  if (u.startsWith(PLEX)) {
    if (init?.headers?.["X-Plex-Token"] !== JETON) return new Response("{}", { status: 401 });
    const c = u.slice(PLEX.length);
    if (c === "/") return Response.json({ MediaContainer: {} });
    if (c === "/library/sections") return Response.json({ MediaContainer: { Directory: [{ key: "1", title: "Séries", type: "show" }, { key: "2", title: "Animés", type: "show" }, { key: "9", title: "Films", type: "movie" }] } });
    if (c === "/library/sections/1/all") return Response.json({ MediaContainer: { Metadata: [{ ratingKey: "11", title: "Alpha", year: 2020, updatedAt: 1, addedAt: 1, leafCount: 1 }] } });
    if (c === "/library/sections/2/all") return Response.json({ MediaContainer: { Metadata: [{ ratingKey: "22", title: "Anime", year: 2021, updatedAt: 1, addedAt: 1, leafCount: 1 }] } });
    const m = c.match(/^\/library\/metadata\/(\d+)(\/allLeaves)?$/);
    if (m && !m[2]) return Response.json({ MediaContainer: { Metadata: [{ ratingKey: m[1], title: m[1] === "11" ? "Alpha" : "Anime", year: 2020, librarySectionID: 1, Guid: [{ id: `tvdb://${1000 + Number(m[1])}` }] }] } });
    if (m) return Response.json({ MediaContainer: { librarySectionID: 1, Metadata: [] } });
    return new Response("{}", { status: 404 });
  }
  if (u.includes("/lookup/shows?thetvdb=")) return Response.json({ id: 5000, name: "x" });
  if (/\/shows\/\d+\/episodes/.test(u)) return Response.json([{ id: 1, name: "Ep 1", season: 1, number: 1, airdate: "2020-01-01", airstamp: null, type: "regular" }]);
  return new Response("[]", { status: 404 });
}) as any;

async function moteur(nom: string) {
  const db = await ouvrirBase(nom, fabrique!);
  await garderJeton(db, JETON, { machineId: "M1", url: PLEX, nom: "Salon" });
  db.close();
  const files = creerFiles({ tvmaze: { ecartMs: 0, fetch: f }, anilist: { ecartMs: 0, fetch: f }, fribb: { ecartMs: 0, fetch: f } });
  return creerMoteur({ fabrique: fabrique!, f, files, fribb: { entriesFor: async () => [], entryForId: async () => { throw new Error("non"); } } as any });
}
// creerMoteur ouvre la base « plexseriesplanner » : une base propre par test, via une fabrique neuve.
async function neuf() { fabrique = new ((await import("fake-indexeddb" as string)).IDBFactory)(); const db = await ouvrirBase("plexseriesplanner", fabrique!); await garderJeton(db, JETON, { machineId: "M1", url: PLEX, nom: "Salon" }); db.close();
  const files = creerFiles({ tvmaze: { ecartMs: 0, fetch: f }, anilist: { ecartMs: 0, fetch: f }, fribb: { ecartMs: 0, fetch: f } });
  return creerMoteur({ fabrique: fabrique!, f, files, fribb: { entriesFor: async () => [], entryForId: async () => { throw new Error("non"); } } as any }); }
void moteur;

test("première connexion : rien n'est synchronisé avant le choix ; seule la bibliothèque choisie l'est", opts, async () => {
  const { api, autonome } = await neuf();
  let e = await autonome.etat();
  assert.deepEqual([e.connecte, e.bibliothequesAChoisir, e.perimee], [true, true, true]);
  assert.equal(await autonome.actualiserSiPerimee(), null);
  assert.equal((await autonome.actualiser()).statut, "a_choisir");
  assert.deepEqual(await api.library(), []);
  assert.deepEqual((await autonome.bibliothequesPlex()).map((b) => [b.key, b.suivie]), [["1", false], ["2", false]]);
  await assert.rejects(() => autonome.choisirBibliotheques([]), ApiError);
  await autonome.choisirBibliotheques(["1"]);
  e = await autonome.etat();
  assert.equal(e.bibliothequesAChoisir, false);
  const r = await autonome.actualiser();
  assert.deepEqual([r.statut, r.ajoutees], ["termine", 1]);
  assert.deepEqual((await api.library()).map((s) => s.title), ["Alpha"]);
  e = await autonome.etat();
  assert.deepEqual([e.perimee, e.reprise], [false, false]);
  assert.equal(await autonome.actualiserSiPerimee(), null);
  assert.equal((await api.syncRuns()).length, 1);
  assert.equal((await api.audit()).length, 1);
  assert.ok(Array.isArray(await api.agenda()));
});

test("routes : couvertes (favori, statut Plex), neutres (auth) et masquées (lecteur) ; aucun jeton dans les réponses", opts, async () => {
  const { api, autonome } = await neuf();
  await autonome.choisirBibliotheques(["1"]); await autonome.actualiser();
  const [s] = await api.library();
  await api.setFavorite(s.id, true);
  assert.equal((await api.library())[0].favorite, 1);
  const st = await api.plexStatus();
  assert.deepEqual([st.connected, st.name], [true, "Salon"]);
  assert.deepEqual(await api.authStatus(), { configured: false, authenticated: true, required: false });
  await assert.rejects(() => api.watchStart(s.id, "x"), /Non disponible/);
  await assert.rejects(() => api.login("x"), ApiError);
  assert.ok(!JSON.stringify([await api.library(), st, await autonome.etat()]).includes(JETON));
  await api.deleteShow(s.rating_key);
  assert.equal((await api.library()).length, 0);
  await api.plexDisconnect();
  assert.equal((await autonome.etat()).connecte, false);
});
