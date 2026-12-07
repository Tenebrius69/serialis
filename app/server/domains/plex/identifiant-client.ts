import { randomUUID } from "node:crypto";
import { db } from "../../data/db";
import { PLEX_CLIENT_ID } from "../../config";

/** Ancien identifiant commun à toutes les installations : gardé par celles qui existaient déjà (leur connexion Plex en dépend). */
export const ID_CLIENT_HISTORIQUE = "plex-series-planner-unique-id";
const CLE = "plex_client_id";
let memo: string | null = null;

/** Installation antérieure à l'identifiant propre : déjà des serveurs, un accès, un jeton de compte ou un mot de passe. */
function installationExistante(): boolean {
  const un = (sql: string) => !!db.prepare(sql).get();
  return un("SELECT 1 FROM sources LIMIT 1") || un("SELECT 1 FROM server_access LIMIT 1")
    || un("SELECT 1 FROM settings WHERE key IN ('plex_compte_jeton', 'auth_password') LIMIT 1");
}

/**
 * Identifiant client Plex (X-Plex-Client-Identifier). Ordre : PLEX_CLIENT_ID, valeur enregistrée dans la base,
 * sinon ancien identifiant pour une installation existante, sinon un identifiant aléatoire propre à cette installation.
 */
export function identifiantClientPlex(): string {
  if (PLEX_CLIENT_ID) return PLEX_CLIENT_ID;
  if (memo) return memo;
  const lu = (db.prepare("SELECT value FROM settings WHERE key = ?").get(CLE) as { value?: string } | undefined)?.value;
  if (lu) return (memo = lu);
  const nouveau = installationExistante() ? ID_CLIENT_HISTORIQUE : randomUUID();
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").run(CLE, nouveau);
  return (memo = (db.prepare("SELECT value FROM settings WHERE key = ?").get(CLE) as { value: string }).value);
}
