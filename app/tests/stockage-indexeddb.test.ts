// Tests du port IndexedDB. Lancement : npx tsx --test tests/stockage-indexeddb.test.ts
// Nécessite `fake-indexeddb` (devDependency) ; sans lui, les tests sont ignorés.
import { test } from "node:test";
import assert from "node:assert/strict";

let fabrique: IDBFactory | null = null;
try { fabrique = new ((await import("fake-indexeddb" as string)).IDBFactory)(); } catch { /* absent */ }
const opts = { skip: fabrique ? false : "fake-indexeddb non installé" };

const { ouvrirBase, stockageIndexedDb } = await import("../src/autonome/stockage-indexeddb");
let n = 0;
const nouveau = async () => stockageIndexedDb(await ouvrirBase(`test${++n}`, fabrique!));
const infoFichier: any = { resolution: "1080", container: "mkv", video_codec: "h264", video_profile: null, hdr: null, audio_codec: "aac", audio_channels: 2,
  framerate: null, bitrate_kbps: 1, size_bytes: 1, duration_ms: 1, watched: 0, plex_updated_at: 1, plex_rating_key: "9" };

test("lecture / écriture : épisode et fichier", opts, async () => {
  const st = await nouveau();
  const id = await st.creerEpisode(1, { saison: 1, numero: 2, titre: "T", dateDiffusion: "2026-01-01", dureeMin: 40 });
  assert.deepEqual(await st.trouverEpisode(1, 1, 2), { id });
  await st.creerFichier(id, infoFichier);
  assert.equal((await st.premierFichier(id))?.plex_rating_key, "9");
  assert.deepEqual(await st.saisonsSeulementPlex(1), [{ season: 1, files: 1 }]);
});

test("transaction : tout ou rien", opts, async () => {
  const st = await nouveau();
  await assert.rejects(st.transaction(async () => {
    await st.creerEpisode(1, { saison: 1, numero: 1, titre: null, dateDiffusion: null, dureeMin: null });
    throw new Error("échec");
  }), /échec/);
  assert.equal(await st.trouverEpisode(1, 1, 1), undefined);
  await st.transaction(async () => { await st.creerEpisode(1, { saison: 1, numero: 1, titre: null, dateDiffusion: null, dureeMin: null }); });
  assert.ok(await st.trouverEpisode(1, 1, 1));
});

test("export puis import JSON, sans secret", opts, async () => {
  const a = await nouveau();
  await a.creerEpisode(1, { saison: 1, numero: 1, titre: "X", dateDiffusion: null, dureeMin: null });
  const json = await a.exporterJson();
  assert.ok(!json.includes('"secrets"'));
  const b = await nouveau();
  await b.importerJson(json);
  assert.ok(await b.trouverEpisode(1, 1, 1));
  await assert.rejects(b.importerJson('{"format":"autre"}'), /pas une sauvegarde/);
  await assert.rejects(b.importerJson(JSON.stringify({ ...JSON.parse(json), version: 99 })), /trop récente/);
});

test("import refusé : __proto__ ou fichier trop gros", opts, async () => {
  const st = await nouveau();
  const base = (lignes: string) => `{"format":"${NOM}","version":1,"magasins":{"series":[${lignes}]}}`;
  const { NOM_FORMAT_EXPORT: NOM } = await import("../src/autonome/stockage-indexeddb");
  await assert.rejects(st.importerJson(base('{"id":1,"__proto__":{"x":1}}')), /interdite/);
  await assert.rejects(st.importerJson(base('{"id":1,"a":{"constructor":1}}')), /interdite/);
  await assert.rejects(st.importerJson(base("1")), /invalide/);
  await assert.rejects(st.importerJson("x".repeat(50_000_001)), /volumineuse/);
});
