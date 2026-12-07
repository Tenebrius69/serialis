import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { createSchema, SCHEMA_VERSION } from "../server/data/schema";

const REF = path.resolve(process.cwd(), "data/reel.ref-e0.db");
const TABLES = ["sources", "sections", "series", "episodes", "episode_files", "external_ids", "server_access"];
const compte = (d: Database.Database) => Object.fromEntries(TABLES.map((t) => [t, (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as any).n]));

test("migration v2 -> v3 d'une copie : comptages identiques, owned=1, idempotente, cascade d'un ami", { skip: !fs.existsSync(REF) }, () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "mig-v3-"));
  const copie = path.join(dossier, "copie.db");
  fs.copyFileSync(REF, copie);
  const d = new Database(copie);
  d.pragma("foreign_keys = ON");
  const avant = compte(d);
  createSchema(d);
  assert.equal(SCHEMA_VERSION, 5);
  assert.deepEqual(compte(d), avant);
  assert.equal((d.prepare("SELECT value v FROM settings WHERE key = 'schema_version'").get() as any).v, "5");
  const possedee = d.prepare("SELECT id, owned, origin, state, fail_count FROM sources ORDER BY id").all() as any[];
  assert.ok(possedee.length > 0 && possedee.every((s) => s.owned === 1 && s.state === "actif" && s.fail_count === 0));
  const sansSource = (d.prepare("SELECT COUNT(*) n FROM series WHERE source_id IS NULL AND section_id IS NOT NULL").get() as any).n;
  assert.equal(sansSource, 0);

  createSchema(d);
  assert.deepEqual(compte(d), avant);

  // Source d'ami fictive : son retrait n'a aucun effet sur la source possédée
  const ami = Number(d.prepare("INSERT INTO sources (name, kind, machine_id, owned, origin) VALUES ('Ami test', 'plex', 'machine-ami', 0, 'account')").run().lastInsertRowid);
  const sec = Number(d.prepare("INSERT INTO sections (source_id, plex_key, title) VALUES (?, '1', 'Séries')").run(ami).lastInsertRowid);
  const ser = Number(d.prepare("INSERT INTO series (section_id, rating_key, title) VALUES (?, 'k1', 'Série ami')").run(sec).lastInsertRowid);
  assert.equal((d.prepare("SELECT source_id s FROM series WHERE id = ?").get(ser) as any).s, ami);
  d.prepare("INSERT INTO server_access (source_id, url, token) VALUES (?, 'https://ami', 'x')").run(ami);
  d.prepare("DELETE FROM sources WHERE id = ?").run(ami);
  assert.deepEqual(compte(d), avant);
  d.close();
});
