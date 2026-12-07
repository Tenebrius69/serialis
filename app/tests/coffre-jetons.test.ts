import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { cheminCle, enregistrerFonctionsSql, migrerJetons, ouvrirCoffre, ErreurCoffre } from "../server/data/coffre-jetons";

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "coffre-"));
const JETON = "JETON-DE-TEST-0123456789-abcdef";
const nouvelleBase = (nom: string) => {
  const d = new Database(path.join(dossier, nom));
  d.exec("CREATE TABLE server_access (source_id INTEGER PRIMARY KEY, url TEXT NOT NULL, token TEXT NOT NULL)");
  return d;
};

test("aller-retour AES-256-GCM, IV aléatoire, format versionné", () => {
  const c = ouvrirCoffre(path.join(dossier, "a.cle"));
  const x = c.chiffrer(JETON), y = c.chiffrer(JETON);
  assert.ok(x.startsWith("v1:") && !x.includes(JETON));
  assert.notEqual(x, y);
  assert.equal(c.dechiffrer(x), JETON);
  assert.equal(c.chiffrer(x), x);
  assert.equal(c.dechiffrer(JETON), JETON);
  assert.equal(c.dechiffrer(x.slice(0, -4) + "AAAA"), "");
  assert.equal((fs.statSync(path.join(dossier, "a.cle")).mode & 0o777), 0o600);
});

test("clé absente : erreur propre ; chemin réglable", () => {
  assert.throws(() => ouvrirCoffre(path.join(dossier, "absente.cle"), false), ErreurCoffre);
  assert.equal(cheminCle("/x/base.db", { SERIALIS_CLE_FICHIER: "/run/secrets/k" } as any), "/run/secrets/k");
  assert.equal(cheminCle("/x/base.db", {} as any), "/x/serialis.cle");
});

test("migration : jeton en clair chiffré, plus aucune trace dans le fichier, idempotent, SQL transparent", () => {
  const d = nouvelleBase("b.db");
  d.prepare("INSERT INTO server_access VALUES (1, 'https://a', ?)").run(JETON);
  const c = ouvrirCoffre(path.join(dossier, "b.cle"));
  assert.deepEqual(migrerJetons(d, c), { chiffres: 1, perdus: 0 });
  assert.deepEqual(migrerJetons(d, c), { chiffres: 0, perdus: 0 });
  enregistrerFonctionsSql(d, c);
  assert.equal((d.prepare("SELECT dechiffrer_jeton(token) t FROM server_access").get() as any).t, JETON);
  d.close();
  for (const f of fs.readdirSync(dossier).filter((n) => n.startsWith("b.db"))) {
    assert.ok(!fs.readFileSync(path.join(dossier, f)).includes(JETON), `jeton en clair dans ${f}`);
  }
});

test("clé perdue : jetons effacés sans plantage, Plex à reconnecter", () => {
  const d = nouvelleBase("c.db");
  const c1 = ouvrirCoffre(path.join(dossier, "c1.cle"));
  d.prepare("INSERT INTO server_access VALUES (1, 'https://a', ?)").run(c1.chiffrer(JETON));
  const c2 = ouvrirCoffre(path.join(dossier, "c2.cle"));
  assert.ok(c2.cleCreee);
  assert.deepEqual(migrerJetons(d, c2), { chiffres: 0, perdus: 1 });
  assert.equal((d.prepare("SELECT token t FROM server_access").get() as any).t, "");
  d.close();
});
