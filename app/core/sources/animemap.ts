// Correspondance des animes (Fribb / anime-lists) : analyse du fichier, index et recherche par TVDB / TMDB / IMDb. Pur : aucun fichier ni réseau.
// Licence du fichier non précisée : jamais dans le dépôt ni dans une publication ; seul un cache local (dossier de données du serveur, IndexedDB de la PWA) le garde.

export const URL_CORRESPONDANCE = "https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json";
export const OCTETS_MAX = 20 * 1024 * 1024;
const TYPES = new Set(["TV", "ONA", "OVA", "SPECIAL", "TV_SHORT"]);

export interface AnimeEntry { id: number; type: string; season: number; offset: number | null }
export interface Raw { type?: string; anilist_id?: number; tvdb_id?: number; themoviedb_id?: { tv?: number }; imdb_id?: string[] | string; season?: { tvdb?: number; tmdb?: number }; episode_offset?: { tvdb?: number; tmdb?: number } }
type Key = "tvdb" | "tmdb" | "imdb";
export interface Index { byTvdb: Map<number, Raw[]>; byTmdb: Map<number, Raw[]>; byImdb: Map<string, Raw[]>; byAnilist: Map<number, Raw> }
export type IdsSerie = { tvdb_id?: number | null; tmdb_id?: number | null; imdb_id?: string | null };

/** Le texte est-il bien la correspondance (tableau d'entrées, un minimum d'entrées) ? */
export function parse(text: string): Raw[] | null {
  try {
    const d = JSON.parse(text);
    return Array.isArray(d) && d.length >= 1000 && d.every((e) => e && typeof e === "object") ? d : null;
  } catch { return null; }
}

function push<K>(m: Map<K, Raw[]>, k: K, e: Raw) { const a = m.get(k); if (a) a.push(e); else m.set(k, [e]); }

export function buildIndex(list: Raw[]): Index {
  const ix: Index = { byTvdb: new Map(), byTmdb: new Map(), byImdb: new Map(), byAnilist: new Map() };
  for (const e of list) {
    if (!Number.isInteger(e.anilist_id) || !TYPES.has(String(e.type))) continue;
    ix.byAnilist.set(e.anilist_id!, e);
    if (Number.isInteger(e.tvdb_id)) push(ix.byTvdb, e.tvdb_id!, e);
    const tv = e.themoviedb_id?.tv;
    if (Number.isInteger(tv)) push(ix.byTmdb, tv!, e);
    for (const i of Array.isArray(e.imdb_id) ? e.imdb_id : e.imdb_id ? [e.imdb_id] : []) if (typeof i === "string") push(ix.byImdb, i, e);
  }
  return ix;
}

function toEntry(e: Raw, key: Key): AnimeEntry {
  const order: ("tvdb" | "tmdb")[] = key === "tmdb" ? ["tmdb", "tvdb"] : ["tvdb", "tmdb"];
  const season = order.map((k) => e.season?.[k]).find((x) => Number.isInteger(x)) ?? (e.type === "SPECIAL" ? 0 : 1);
  const offset = order.map((k) => e.episode_offset?.[k]).find((x) => Number.isInteger(x)) ?? null;
  return { id: e.anilist_id!, type: String(e.type), season: season as number, offset: offset as number | null };
}

const byOrder = (a: AnimeEntry, b: AnimeEntry) => a.season - b.season || (a.offset ?? 0) - (b.offset ?? 0) || a.id - b.id;

/** Entrées d'animation d'une série Plex : TVDB, sinon TMDB, sinon IMDb ; films exclus ; vide si rien ou index absent. */
export function entriesFor(ix: Index | null, show: IdsSerie): AnimeEntry[] {
  if (!ix) return [];
  const tries: [Key, Raw[] | undefined][] = [
    ["tvdb", show.tvdb_id ? ix.byTvdb.get(Number(show.tvdb_id)) : undefined],
    ["tmdb", show.tmdb_id ? ix.byTmdb.get(Number(show.tmdb_id)) : undefined],
    ["imdb", show.imdb_id ? ix.byImdb.get(String(show.imdb_id)) : undefined],
  ];
  for (const [key, list] of tries) {
    if (list?.length) {
      const seen = new Set<number>();
      return list.filter((e) => !seen.has(e.anilist_id!) && seen.add(e.anilist_id!)).map((e) => toEntry(e, key)).sort(byOrder);
    }
  }
  return [];
}

/** Saison et décalage connus pour un identifiant AniList (choix manuel) ; saison 1 sans décalage si absent de la correspondance. */
export function entryForId(ix: Index | null, anilistId: number): AnimeEntry {
  const raw = ix?.byAnilist.get(anilistId);
  return raw ? toEntry(raw, "tvdb") : { id: anilistId, type: "TV", season: 1, offset: null };
}

/** Fiche principale d'une série : la première saison numérotée (jamais un épisode spécial s'il y a mieux). */
export const mainEntry = (l: AnimeEntry[]): AnimeEntry => l.find((e) => e.season > 0) ?? l[0];

/** Choix manuel d'une fiche : toutes les fiches de la même série (même TVDB, sinon même TMDB), films exclus ; la fiche seule si elle est inconnue. */
export function entriesAround(ix: Index | null, anilistId: number): AnimeEntry[] {
  const raw = ix?.byAnilist.get(anilistId);
  if (!ix || !raw) return [entryForId(ix, anilistId)];
  const tv = raw.themoviedb_id?.tv;
  const [key, list]: [Key, Raw[] | undefined] = raw.tvdb_id ? ["tvdb", ix.byTvdb.get(Number(raw.tvdb_id))] : Number.isInteger(tv) ? ["tmdb", ix.byTmdb.get(tv!)] : ["tvdb", undefined];
  const seen = new Set<number>();
  const out = (list ?? []).filter((e) => !seen.has(e.anilist_id!) && seen.add(e.anilist_id!)).map((e) => toEntry(e, key)).sort(byOrder);
  return out.some((e) => e.id === anilistId) ? out : [entryForId(ix, anilistId)];
}

/** Nombre de séries retrouvées dans l'index. */
export function compterConnues(ix: Index | null, shows: IdsSerie[]): number {
  if (!ix) return 0;
  return shows.filter((s) => (s.tvdb_id && ix.byTvdb.has(Number(s.tvdb_id))) || (s.tmdb_id && ix.byTmdb.has(Number(s.tmdb_id))) || (s.imdb_id && ix.byImdb.has(String(s.imdb_id)))).length;
}
