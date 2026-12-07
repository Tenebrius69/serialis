import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";

/** Préfixe de version du format chiffré : « v1: » + base64(IV 12 octets | étiquette 16 octets | chiffré). */
const PREFIXE = "v1:";

export class ErreurCoffre extends Error {
  constructor(message: string) { super(message); this.name = "ErreurCoffre"; }
}

export interface Coffre {
  /** Vrai si le fichier de clé vient d'être créé (aucune valeur chiffrée antérieure ne peut alors être relue). */
  cleCreee: boolean;
  chiffrer(clair: string): string;
  /** Renvoie le clair ; une valeur sans préfixe est rendue telle quelle (migration) ; une valeur illisible donne « ». */
  dechiffrer(valeur: string): string;
  estChiffre(valeur: string): boolean;
}

/** Chemin du fichier de clé : SERIALIS_CLE_FICHIER, sinon `serialis.cle` à côté de la base. */
export function cheminCle(cheminBase: string, env: NodeJS.ProcessEnv = process.env): string {
  const voulu = (env.SERIALIS_CLE_FICHIER || "").trim();
  return voulu ? path.resolve(voulu) : path.join(path.dirname(path.resolve(cheminBase)), "serialis.cle");
}

function lireCle(chemin: string): Buffer {
  const cle = Buffer.from(fs.readFileSync(chemin, "utf8").trim(), "base64");
  if (cle.length !== 32) throw new ErreurCoffre("Le fichier de clé des jetons est invalide (32 octets attendus).");
  return cle;
}

/**
 * Ouvre le coffre. `creer` : crée le fichier (mode 600, jamais écrasé) s'il manque ; sinon erreur explicite.
 * La clé n'est jamais journalisée.
 */
export function ouvrirCoffre(chemin: string, creer = true): Coffre {
  let cleCreee = false;
  if (!fs.existsSync(chemin)) {
    if (!creer) throw new ErreurCoffre("Fichier de clé des jetons introuvable : reconnectez Plex pour en recréer.");
    fs.mkdirSync(path.dirname(chemin), { recursive: true });
    fs.writeFileSync(chemin, crypto.randomBytes(32).toString("base64") + "\n", { mode: 0o600, flag: "wx" });
    cleCreee = true;
  }
  try { fs.chmodSync(chemin, 0o600); } catch { /* volume sans permissions (secret Docker en lecture seule) */ }
  const cle = lireCle(chemin);
  const estChiffre = (v: string) => typeof v === "string" && v.startsWith(PREFIXE);
  return {
    cleCreee,
    estChiffre,
    chiffrer(clair) {
      if (!clair || estChiffre(clair)) return clair;
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", cle, iv);
      const donnees = Buffer.concat([c.update(clair, "utf8"), c.final()]);
      return PREFIXE + Buffer.concat([iv, c.getAuthTag(), donnees]).toString("base64");
    },
    dechiffrer(valeur) {
      if (!valeur || !estChiffre(valeur)) return valeur ?? "";
      try {
        const b = Buffer.from(valeur.slice(PREFIXE.length), "base64");
        const d = crypto.createDecipheriv("aes-256-gcm", cle, b.subarray(0, 12));
        d.setAuthTag(b.subarray(12, 28));
        return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
      } catch {
        return "";
      }
    },
  };
}

export interface BilanJetons { chiffres: number; perdus: number }

/**
 * Chiffre les jetons en clair de server_access (idempotent). Si des valeurs
 * chiffrées sont illisibles (clé perdue ou remplacée) : effacées, Plex est à reconnecter (pas de plantage).
 * Les traces en clair sont purgées (secure_delete, VACUUM) quand quelque chose a changé.
 */
export function migrerJetons(d: Database.Database, coffre: Coffre): BilanJetons {
  const lignes = d.prepare("SELECT source_id, token FROM server_access WHERE token <> ''").all() as { source_id: number; token: string }[];
  let chiffres = 0, perdus = 0;
  d.pragma("secure_delete = ON");
  d.transaction(() => {
    const maj = d.prepare("UPDATE server_access SET token = ? WHERE source_id = ?");
    for (const l of lignes) {
      if (coffre.estChiffre(l.token)) {
        if (coffre.dechiffrer(l.token) === "") { maj.run("", l.source_id); perdus++; }
      } else { maj.run(coffre.chiffrer(l.token), l.source_id); chiffres++; }
    }
  })();
  if (chiffres || perdus) { d.exec("VACUUM"); d.pragma("wal_checkpoint(TRUNCATE)"); }
  if (perdus) console.warn(`Coffre des jetons : clé perdue, ${perdus} accès Plex à reconnecter (Outils > Plex).`);
  return { chiffres, perdus };
}

/** Expose chiffrer / dechiffrer comme fonctions SQL (`chiffrer_jeton`, `dechiffrer_jeton`) pour les requêtes existantes. */
export function enregistrerFonctionsSql(d: Database.Database, coffre: Coffre) {
  d.function("chiffrer_jeton", { deterministic: false }, (v: unknown) => coffre.chiffrer(String(v ?? "")));
  d.function("dechiffrer_jeton", { deterministic: false }, (v: unknown) => coffre.dechiffrer(String(v ?? "")));
}
