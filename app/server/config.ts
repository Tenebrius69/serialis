import dotenv from "dotenv";

dotenv.config();

const list = (v?: string) => (v || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export const IS_PROD = process.env.NODE_ENV === "production";
export const PORT = Number(process.env.PORT) || 3000;
/** Usage local : par défaut l'appli n'écoute que sur 127.0.0.1 (en conteneur, définir HOST=0.0.0.0). */
export const HOST = process.env.HOST || "127.0.0.1";
export const DB_PATH = process.env.PLEX_PLANNER_DB_PATH || "plex_planner.db";
export const JSON_LIMIT = process.env.JSON_LIMIT || "2mb";

/** Identifiant client Plex imposé (prioritaire). Vide = identifiant propre à l'installation, conservé dans la base (voir identifiant-client.ts). */
export const PLEX_CLIENT_ID = (process.env.PLEX_CLIENT_ID || "").trim();
/**
 * Certificat des serveurs Plex. Par défaut (vide) : toujours vérifié pour *.plex.direct et les noms publics ; auto-signé toléré
 * seulement pour une adresse IP privée littérale ou un nom manifestement local (sans point, .local, .lan, .home.arpa, .internal).
 * PLEX_TLS_STRICT=1 : vérifié partout. PLEX_TLS_STRICT=0 : jamais vérifié (ancien comportement, déconseillé).
 */
export const PLEX_TLS_MODE: "strict" | "auto" | "aucun" =
  process.env.PLEX_TLS_STRICT === "1" ? "strict" : process.env.PLEX_TLS_STRICT === "0" ? "aucun" : "auto";
/** Liste blanche facultative des hôtes Plex joignables (ex. « 10.0.0.20,plex.direct »). Vide = tout hôte hors liens locaux. */
export const PLEX_ALLOWED_HOSTS = list(process.env.PLEX_ALLOWED_HOSTS);

/** Hôtes autorisés dans l'en-tête Host en plus de localhost, 127.0.0.1 et [::1] (ex. « serialis.lan,10.0.0.20:3000 »). */
export const ALLOWED_HOSTS = list(process.env.ALLOWED_HOSTS);
/**
 * Adresses IP privées littérales (10/8, 172.16/12, 192.168/16, IPv6 fc00::/7) acceptées dans l'en-tête Host sans ALLOWED_HOSTS,
 * pour un premier démarrage en réseau local. Jamais un nom (pas de DNS rebinding possible). ALLOW_PRIVATE_IP_HOSTS=0 pour les refuser.
 */
export const ALLOW_PRIVATE_IP_HOSTS = process.env.ALLOW_PRIVATE_IP_HOSTS !== "0";

/** Authentification : derrière un proxy de confiance (Traefik), lit X-Forwarded-Proto / X-Forwarded-For. */
export const TRUST_PROXY = process.env.TRUST_PROXY === "1";
/** Autorise la création du premier mot de passe depuis une connexion non locale (déconseillé). */
export const AUTH_SETUP_ANYWHERE = process.env.AUTH_SETUP_ANYWHERE === "1";
/** Force l'attribut Secure du cookie de session (HTTPS terminé en amont sans en-tête fiable). */
export const COOKIE_SECURE = process.env.COOKIE_SECURE === "1";
export const HOTE_LOCAL = ["127.0.0.1", "::1", "localhost"].includes(HOST.toLowerCase());

/** Profil « serveur d'ami » (non possédé) : plafonds de lecture et délais, jamais assouplis par l'environnement. */
export const AMI_JSON_MAX = 5 * 1024 * 1024;
export const AMI_IMAGE_MAX = 1024 * 1024;
export const AMI_DELAI_MS = 15000;
export const AMI_DELAI_IDENTITE_MS = 5000;
/** Lecture des épisodes d'une série (allLeaves, avec pistes) : plus lente que les listes, mais bornée. */
export const AMI_DELAI_FEUILLES_MS = 45000;
