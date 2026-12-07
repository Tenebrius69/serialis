/**
 * Empreinte de non-régression de l'API de lecture (étape E0 du plan multi-Plex).
 *
 * Fonctionnement :
 * - copie figée app/data/reel.ref-e0.db (créée une fois depuis reel.db, lecture seule, API backup, droits 600) copiée vers un fichier temporaire ;
 *   ainsi la référence ne dépend plus des synchros Plex qui modifient reel.db ;
 * - serveur Express éphémère sur 127.0.0.1 (port libre), routes de lecture seulement, sans authentification ;
 * - aucun appel à Plex ni à Internet : /api/library/audit (GET) et les recherches externes sont volontairement exclus ;
 * - empreinte SHA-256 par route, sur le JSON aux clés triées ; nombre d'éléments par route.
 *
 * Champs volatils exclus de l'empreinte (listés ici une fois pour toutes) :
 * - tout champ d'horodatage se terminant par _at ou At, ou par _ms (ex. updated_at, audited_at, started_at, last_seen_at, expires_at, updatedAt) ;
 * - durées et calculs du moment : duration, duree, elapsed_ms, now, today, generated_at, computed_at ;
 * - compteurs « jours restants » calculés à partir de la date du jour (champs contenant jours_restant).
 * La liste des clés réellement exclues est affichée à l'exécution.
 *
 * Lancement : npx tsx --test tests/empreinte-api.test.ts (dans app/, via mise exec --)
 * Écrit app/tests/empreinte-api.reference.json (empreintes et nombres d'éléments seulement).
 * Avec EMPREINTE_COMPARER=1 : compare à la référence au lieu de l'écrire.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import Database from "better-sqlite3";
import express from "express";

const DOSSIER = path.dirname(fileURLToPath(import.meta.url));
const REEL = path.resolve(DOSSIER, "..", "data", "reel.db");
const FIGEE = path.resolve(DOSSIER, "..", "data", "reel.ref-e0.db");
const REFERENCE = path.join(DOSSIER, "empreinte-api.reference.json");

let dossierTemp = "";
let serveur: Server | null = null;
let base = "";

function estVolatil(cle: string): boolean {
  return /_at$|At$|_ms$/.test(cle) || /^(duration|duree|elapsed_ms|now|today|generated_at|computed_at)$/.test(cle) || /jours_restant/.test(cle);
}

/** Forme canonique : clés triées, champs volatils retirés ; les tableaux gardent leur ordre. */
function canon(valeur: unknown, exclus: Set<string>): unknown {
  if (Array.isArray(valeur)) return valeur.map((v) => canon(v, exclus));
  if (valeur && typeof valeur === "object") {
    const sortie: Record<string, unknown> = {};
    for (const cle of Object.keys(valeur).sort()) {
      if (estVolatil(cle)) { exclus.add(cle); continue; }
      sortie[cle] = canon((valeur as Record<string, unknown>)[cle], exclus);
    }
    return sortie;
  }
  return valeur;
}

/** Nombre d'éléments : longueur du tableau, ou somme des tableaux de premier niveau. */
function compter(corps: unknown): number {
  if (Array.isArray(corps)) return corps.length;
  if (corps && typeof corps === "object") {
    return Object.values(corps).reduce((total: number, v) => (Array.isArray(v) ? total + v.length : total), 0);
  }
  return 0;
}

/** Copie figée de reel.db (API backup, lecture seule sur la source), créée une seule fois, droits 600. */
async function creerFigee(): Promise<void> {
  const source = new Database(REEL, { readonly: true, fileMustExist: true });
  try { await source.backup(FIGEE); } finally { source.close(); }
  fs.chmodSync(FIGEE, 0o600);
}

async function preparer(): Promise<string[]> {
  dossierTemp = fs.mkdtempSync(path.join(os.tmpdir(), "empreinte-api-"));
  const copie = path.join(dossierTemp, "copie-e0.db");
  if (!fs.existsSync(FIGEE)) {
    await creerFigee();
    console.log("Copie figée reel.ref-e0.db absente : créée depuis reel.db.");
  }
  fs.copyFileSync(FIGEE, copie);
  process.env.PLEX_PLANNER_DB_PATH = copie;

  const { libraryRouter } = await import("../server/http/routes/library");
  const { plexRouter } = await import("../server/http/routes/plex");
  const { settingsRouter } = await import("../server/http/routes/settings");
  const { listSources } = await import("../server/domains/reglages/sources");

  const app = express();
  app.use(express.json());
  app.use("/api/library", libraryRouter);
  app.use("/api/plex", plexRouter);
  app.use("/api/settings", settingsRouter);
  app.get("/api/sources", (_req, res) => res.json(listSources()));

  serveur = await new Promise<Server>((ok) => {
    const s = app.listen(0, "127.0.0.1", () => ok(s));
  });
  const port = (serveur.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;

  const bibliotheque = await (await fetch(`${base}/api/library`)).json() as Array<{ id: number }>;
  const ids = bibliotheque.slice(0, 2).map((s) => s.id);
  return [
    "/api/library",
    "/api/library/identification",
    "/api/library/audit/last",
    ...ids.flatMap((id) => [`/api/library/${id}/identification`, `/api/library/${id}/audit-data`]),
    "/api/plex/status",
    "/api/sources",
    "/api/settings",
  ];
}

async function calculer(routes: string[]) {
  const exclus = new Set<string>();
  const resultat: Record<string, { sha256: string; elements: number }> = {};
  for (const route of routes) {
    const rep = await fetch(base + route);
    assert.equal(rep.status, 200, `${route} : statut ${rep.status}`);
    const corps: unknown = await rep.json();
    const texte = JSON.stringify(canon(corps, exclus));
    resultat[route] = { sha256: createHash("sha256").update(texte).digest("hex"), elements: compter(corps) };
  }
  return { resultat, exclus: [...exclus].sort() };
}

const routes = await preparer();

test("empreinte API : deux calculs identiques, comparaison ou écriture de la référence", async () => {
  const premier = await calculer(routes);
  const second = await calculer(routes);
  assert.deepEqual(second.resultat, premier.resultat, "les deux calculs successifs diffèrent");
  console.log(`Champs volatils exclus rencontrés : ${premier.exclus.join(", ") || "(aucun)"}`);
  for (const [route, r] of Object.entries(premier.resultat)) console.log(`${route} : ${r.elements} élément(s)`);

  if (process.env.EMPREINTE_COMPARER === "1") {
    const ref = JSON.parse(fs.readFileSync(REFERENCE, "utf8")) as { routes: typeof premier.resultat };
    assert.deepEqual(premier.resultat, ref.routes, "empreinte différente de la référence");
  } else {
    fs.writeFileSync(REFERENCE, JSON.stringify({ routes: premier.resultat }, null, 2) + "\n");
  }
});

after(async () => {
  if (serveur) await new Promise<void>((ok) => serveur!.close(() => ok()));
  const { db } = await import("../server/data/db");
  db.close();
  if (dossierTemp) fs.rmSync(dossierTemp, { recursive: true, force: true });
});
