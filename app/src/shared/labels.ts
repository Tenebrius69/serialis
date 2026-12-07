// Libellés français communs (pages, services, pluriels, dates, statuts, langues, pistes).

export const STATUS_ORDER = ["En cours", "À venir", "Terminée", "Annulée", "Inconnue"];

export function statusLabel(raw: string | null | undefined): string {
  const v = (raw || "").toLowerCase();
  if (v === "continuing" || v === "running" || v === "releasing" || v === "hiatus") return "En cours";
  if (v === "ended" || v === "finished") return "Terminée";
  if (v === "to be determined" || v === "in development" || v === "upcoming" || v === "not_yet_released") return "À venir";
  if (v === "canceled" || v === "cancelled") return "Annulée";
  return "Inconnue";
}

const LANGS: Record<string, string> = {
  fra: "Français", fre: "Français", fr: "Français", eng: "Anglais", en: "Anglais", jpn: "Japonais", ja: "Japonais",
  deu: "Allemand", ger: "Allemand", spa: "Espagnol", ita: "Italien", por: "Portugais", rus: "Russe", kor: "Coréen",
  zho: "Chinois", chi: "Chinois", nld: "Néerlandais", dut: "Néerlandais", swe: "Suédois", pol: "Polonais", ara: "Arabe",
  tur: "Turc", dan: "Danois", nor: "Norvégien", fin: "Finnois", hin: "Hindi", und: "Non renseignée",
};
export const langLabel = (code: string | null | undefined) => (code ? LANGS[code.toLowerCase()] ?? code.toUpperCase() : "Non renseignée");
export const isFrench = (code: string | null | undefined) => ["fra", "fre", "fr"].includes((code || "").toLowerCase());

export const audioLabel = (codec?: string, ch?: number) => {
  if (!codec) return "—";
  const c = codec.toUpperCase();
  if (!ch) return c;
  const m: Record<number, string> = { 1: "1.0", 2: "2.0", 3: "2.1", 6: "5.1", 7: "6.1", 8: "7.1" };
  return `${c} ${m[ch] ?? ch}`;
};

/** Nom de chaque page, défini ici seulement (en-tête, menu, barre du bas, titres, renvois dans les textes). */
export const PAGE_NAMES = {
  library: "Bibliothèque", agenda: "Planning", audit: "Audit", trackers: "Référentiels", tools: "Outils", synchro: "Synchronisation",
} as const;

const SERVICE_NAMES: Record<string, string> = { plex: "Plex", tvmaze: "TVMaze", betaseries: "BetaSeries", tmdb: "TMDB", tvdb: "TVDB", trakt: "Trakt", anilist: "AniList" };
/** Nom propre d'un service ; la valeur enregistrée reste l'identifiant en minuscules. */
export const serviceLabel = (id: string) => SERVICE_NAMES[id.toLowerCase()] ?? id;

/** Accord en français : 0 et 1 au singulier. */
export const word = (n: number, one: string, many = `${one}s`) => (n > 1 ? many : one);
export const plural = (n: number, one: string, many?: string) => `${n} ${word(n, one, many)}`;

export const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** « aujourd'hui à 17 h 45 », « hier à 9 h 05 », « le 23 novembre à 9 h 05 » (année ajoutée si différente). */
/** Date venant de la base (SQLite : temps universel, sans fuseau). */
export const dbDate = (x: string) => new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(x) ? x : `${x.replace(" ", "T")}Z`);
export function whenLabel(date: Date, now = new Date()) {
  if (isNaN(date.getTime())) return "date inconnue";
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((day(now) - day(date)) / 86400000);
  const when = ago === 0 ? "aujourd'hui" : ago === 1 ? "hier"
    : `le ${date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" })}`;
  return `${when} à ${date.getHours()} h ${String(date.getMinutes()).padStart(2, "0")}`;
}

const SITE_TYPES: Record<string, string> = {
  tv: "Série animée", tv_short: "Série animée courte", ona: "Animation en ligne", ova: "OVA", special: "Épisode spécial", movie: "Film",
  scripted: "Prises de vues réelles", animation: "Animation", reality: "Téléréalité", documentary: "Documentaire", "talk show": "Talk-show",
  news: "Actualités", variety: "Variétés", "game show": "Jeu télévisé", "panel show": "Débat de plateau", sports: "Sport", "award show": "Cérémonie",
};
/** Type d'une série sur le site de dates (TVMaze), en français. */
export const siteTypeLabel = (t: string | null | undefined) => (t ? SITE_TYPES[t.toLowerCase()] ?? t : "Non renseigné");
const SITE_LANGS: Record<string, string> = {
  ja: "Japonais", english: "Anglais", french: "Français", japanese: "Japonais", german: "Allemand", spanish: "Espagnol", italian: "Italien", korean: "Coréen",
  chinese: "Chinois", portuguese: "Portugais", russian: "Russe", dutch: "Néerlandais", swedish: "Suédois", danish: "Danois", norwegian: "Norvégien",
  turkish: "Turc", hindi: "Hindi", polish: "Polonais", arabic: "Arabe", finnish: "Finnois",
};
/** Langue d'une série sur le site de dates (nom anglais), en français. */
export const siteLangLabel = (l: string | null | undefined) => (l ? SITE_LANGS[l.toLowerCase()] ?? l : "Non renseignée");

/** Texte reçu d'un serveur d'ami : caractères de contrôle et de sens d'écriture retirés, longueur limitée. Toujours affiché en texte (jamais en HTML). */
export const texteAmi = (v: unknown, max = 80): string =>
  (typeof v === "string" ? v : "").replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "").trim().slice(0, max);
