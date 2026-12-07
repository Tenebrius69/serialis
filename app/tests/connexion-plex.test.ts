// Tests sans réseau : fetch simulé, fake-indexeddb, WebCrypto de Node. Lancement : npx tsx --test tests/connexion-plex.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

let fabrique: IDBFactory | null = null;
try { fabrique = new ((await import("fake-indexeddb" as string)).IDBFactory)(); } catch { /* absent */ }
const opts = { skip: fabrique ? false : "fake-indexeddb non installé" };

const { ouvrirBase, stockageIndexedDb } = await import("../src/autonome/stockage-indexeddb");
const { garderJeton, lireJeton, oublier, serveurConnecte } = await import("../src/autonome/coffre-jeton");
const { choisirAdresse, connecter } = await import("../src/autonome/connexion-plex");
const JETON = "jeton-de-test-0123456789";
const serveur: any = { name: "Salon", clientIdentifier: "M1", accessToken: JETON, provides: "server", connections: [
  { uri: "http://10.0.0.5:32400", local: true },
  { uri: "https://1-2-3-4.abc.plex.direct:32400", local: false },
  { uri: "https://10-0-0-5.abc.plex.direct:32400", local: true },
  { uri: "https://relais.plex.direct:8443", relay: true },
] };
const appels: string[] = [];
const faux = (machine = "M1"): typeof fetch => (async (url: any, init: any) => {
  appels.push(String(url));
  const u = String(url);
  if (u.includes("plex.tv/api/v2/resources")) return Response.json([serveur]);
  if (u.endsWith("/identity")) return Response.json({ MediaContainer: { machineIdentifier: machine } });
  return new Response("{}", { status: init?.headers?.["X-Plex-Token"] === JETON ? 200 : 401 });
}) as any;
let n = 0;
const base = () => ouvrirBase(`conn${++n}`, fabrique!);

test("chiffrer puis déchiffrer ; rien en clair dans la base ni dans l'export", opts, async () => {
  const db = await base();
  await garderJeton(db, JETON, { machineId: "M1", url: "https://x", nom: "Salon" });
  assert.equal((await lireJeton(db))?.jeton, JETON);
  const brut: any = await new Promise((ok) => { const r = db.transaction("secrets").objectStore("secrets").getAll(); r.onsuccess = () => ok(r.result); });
  assert.equal(brut.find((l: any) => l.key === "cle-aes").cle.extractable, false);
  assert.ok(!JSON.stringify(brut.map((l: any) => ({ ...l, cle: 0, donnees: Array.from(new Uint8Array(l.donnees ?? [])) }))).includes(JETON));
  assert.ok(!JSON.stringify(await stockageIndexedDb(db).exporterJson()).includes(JETON));
});

test("choix de l'adresse : local https seulement, écartées expliquées, jeton jamais dans l'adresse", opts, async () => {
  appels.length = 0;
  const r = await choisirAdresse(faux(), "cid", serveur, { delaiMs: 500 });
  assert.equal(r.url, "https://10-0-0-5.abc.plex.direct:32400");
  assert.equal(r.ecartees.length, 3);
  assert.ok(r.ecartees.some((e) => /contenu mixte/.test(e.raison)));
  assert.ok(appels.every((a) => !a.includes(JETON) && !a.startsWith("http://")));
  await assert.rejects(choisirAdresse(faux("AUTRE"), "cid", serveur, { delaiMs: 500 }), /injoignable/);
});

test("connexion complète puis déconnexion : clé et jeton effacés", opts, async () => {
  const db = await base();
  const r: any = await connecter(faux(), db, "jeton-compte");
  assert.equal(r.serveur.url, "https://10-0-0-5.abc.plex.direct:32400");
  assert.equal((await lireJeton(db))?.jeton, JETON);
  await oublier(db);
  assert.equal(await lireJeton(db), null);
  assert.equal(await serveurConnecte(db), null);
});

const C = await import("../core/plex-connexion");
test("ami : local et http écartés, relais en dernier", () => {
  const r = C.adressesCandidates([
    { uri: "https://relais.plex.direct:8443", relay: true }, { uri: "http://1.2.3.4:32400" },
    { uri: "https://10-0-0-5.a.plex.direct:32400", local: true }, { uri: "https://9-9-9-9.a.plex.direct:32400" },
  ], { ami: true });
  assert.deepEqual(r.retenues, ["https://9-9-9-9.a.plex.direct:32400", "https://relais.plex.direct:8443"]);
  assert.equal(r.ecartees.length, 2);
});
test("filtrerServeurs garde owned ; liste blanche exacte par clientIdentifier", () => {
  const l = C.filtrerServeurs([{ name: "A", clientIdentifier: "A1", provides: "server", owned: false, connections: [{ uri: "https://h.plex.direct:32400" }] }, { name: "B", clientIdentifier: "B1", provides: "server", owned: true, connections: [{ uri: "https://b.plex.direct:32400" }] }]);
  assert.equal(l[0].owned, false);
  assert.equal(C.urlAutoriseePourAmi("https://h.plex.direct:32400/library/sections", l, "A1"), true);
  assert.equal(C.urlAutoriseePourAmi("https://h.plex.direct:32401/", l, "A1"), false);
  assert.equal(C.urlAutoriseePourAmi("https://autre.plex.direct:32400/", l, "A1"), false);
  assert.equal(C.urlAutoriseePourAmi("https://b.plex.direct:32400/", l, "B1"), false);
  assert.equal(C.urlAutoriseePourAmi("http://h.plex.direct:32400/", l, "A1"), false);
  assert.equal(C.cheminAmiAutorise("/status/sessions"), false);
  assert.equal(C.cheminAmiAutorise("/library/sections"), true);
});
test("identifiants invalides refusés", () => {
  for (const v of ["../x", "a b", "a/b", "a;b", "", "x".repeat(65), "a%2e", 12]) assert.equal(C.clientIdentifierValide(v), false, String(v));
  assert.equal(C.clientIdentifierValide("abc123_-DEF"), true);
  for (const v of ["../1", "1 2", "12a", "", "1".repeat(13)]) assert.equal(C.ratingKeyValide(v), false, v);
  assert.equal(C.ratingKeyValide("12345"), true);
  assert.equal(C.machineIdentifierValide("a b"), false);
});
test("texte piégé nettoyé et tronqué", () => {
  assert.equal(C.nettoyerTexte("a\u202Eb\u0000c\u200Fd\u2066e\u0007"), "abcde");
  assert.equal(C.nettoyerTexte("<script>x</script>"), "<script>x</script>");
  assert.equal(C.nettoyerTexte("x".repeat(10000)).length, 200);
  assert.equal(C.nettoyerTexte("y".repeat(10000), 2000).length, 2000);
  assert.equal(C.nettoyerTexte(null), "");
});
