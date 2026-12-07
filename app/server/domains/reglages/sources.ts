import { db, getApiKey, sqlSeriePossedee } from "../../data/db";
import { cacheUpdatedAt, knownCount } from "../../sources/animemap";

/** Registre unique des sources d'identification (page « Référentiels »). Notes et conditions : docs/SOURCES-IDENTIFICATION.md ; « non précisé » quand la page ne dit rien. */
export type SourceRole = "dates et épisodes" | "identifiants" | "bibliothèque";
export type SourceState = "active" | "désactivée" | "disponible" | "écartée";
export interface Source {
  id: string; name: string; role: SourceRole; covers: string[]; account: boolean; key: "aucune" | "facultative" | "requise";
  state: SourceState; note: string; limits: string | null; licence: string | null; url: string; linked: number; updatedAt: string | null;
}
type Def = Omit<Source, "linked" | "updatedAt" | "state"> & { state?: SourceState };

const S = "séries", A = "animation japonaise", F = "films";
const NP = "non précisé";

const DEFS: Def[] = [
  { id: "plex", name: "Plex", role: "bibliothèque", covers: [S, F, A], account: true, key: "requise", note: "Votre propre serveur : il fournit vos fichiers et leurs identifiants.", limits: null, licence: null, url: "https://www.plex.tv/" },
  { id: "tvmaze", name: "TVMaze", role: "dates et épisodes", covers: [S, A], account: false, key: "aucune", note: "Source principale des dates de diffusion, gratuite et sans compte.", limits: "au moins 20 appels toutes les 10 secondes", licence: "CC BY-SA 4.0, avec lien", url: "https://www.tvmaze.com/api" },
  { id: "betaseries", name: "BetaSeries", role: "dates et épisodes", covers: [S], account: true, key: "requise", note: "Autre source de dates, utilisable avec votre clé personnelle.", limits: NP, licence: NP, url: "https://www.betaseries.com/api/" },
  { id: "anilist", name: "AniList", role: "dates et épisodes", covers: [A], account: false, key: "aucune", note: "Dates et épisodes des animés japonais, gratuit et sans compte (lecture).", limits: "90 requêtes par minute selon la documentation trouvée, 30 en mode dégradé ; ici environ 24", licence: "conditions non lues", url: "https://anilist.co/" },
  { id: "fribb", name: "Correspondance anime (Fribb)", role: "identifiants", covers: [A], account: false, key: "aucune", note: "Fichier qui relie vos séries aux fiches AniList ; gardé en copie locale, renouvelé chaque semaine.", limits: "fichier d'environ 7,5 Mo", licence: "non précisée sur la page", url: "https://github.com/Fribb/anime-lists" },
  { id: "kitsu", name: "Kitsu", role: "dates et épisodes", covers: [A], account: false, key: "aucune", state: "disponible", note: "Animés japonais : pas encore branchée, possible en secours.", limits: NP, licence: "conditions non lues", url: "https://kitsu.io/" },
  { id: "wikidata", name: "Wikidata", role: "identifiants", covers: [S, F, A], account: false, key: "aucune", state: "disponible", note: "Identifiants croisés entre sites : pas encore branchée, possible en secours.", limits: NP, licence: "conditions non lues", url: "https://www.wikidata.org/" },
  { id: "arm", name: "ARM", role: "identifiants", covers: [A], account: false, key: "aucune", state: "disponible", note: "Même correspondance que Fribb, interrogée en ligne : secours du fichier.", limits: "données renouvelées toutes les 24 h", licence: "serveur AGPL-3.0", url: "https://arm.haglund.dev/" },
  { id: "imdb-files", name: "Fichiers IMDb", role: "identifiants", covers: [S, F], account: false, key: "aucune", state: "disponible", note: "Fichiers publics d'IMDb : lourds (56 Mo pour les épisodes), pas encore branchés.", limits: "renouvelés chaque jour", licence: "usage personnel non commercial", url: "https://developer.imdb.com/non-commercial-datasets/" },
  { id: "tmdb", name: "TMDB", role: "identifiants", covers: [S, F, A], account: true, key: "requise", state: "écartée", note: "Écartée pour l'instant : demande un compte.", limits: "environ 40 requêtes par seconde", licence: "usage personnel ; commercial = accord écrit ; mention et logo ; cache de 6 mois", url: "https://www.themoviedb.org/" },
  { id: "omdb", name: "OMDb", role: "identifiants", covers: [S, F], account: true, key: "requise", state: "écartée", note: "Écartée pour l'instant : demande un compte (courriel).", limits: "1 000 requêtes par jour gratuites", licence: "CC BY-NC 4.0", url: "https://www.omdbapi.com/" },
  { id: "thetvdb", name: "TheTVDB", role: "identifiants", covers: [S, F, A], account: true, key: "requise", state: "écartée", note: "Écartée pour l'instant : demande un compte.", limits: NP, licence: "remises pour le libre, lien obligatoire ; gratuité non précisée", url: "https://thetvdb.com/" },
  { id: "simkl", name: "Simkl", role: "identifiants", covers: [S, F, A], account: true, key: "requise", state: "écartée", note: "Écartée : impose la connexion et la synchronisation Simkl.", limits: NP, licence: "gratuit non commercial", url: "https://simkl.com/" },
  { id: "trakt", name: "Trakt", role: "identifiants", covers: [S, F], account: true, key: "requise", state: "écartée", note: "Écartée pour l'instant : demande un compte.", limits: NP, licence: "conditions non lues", url: "https://trakt.tv/" },
  { id: "anidb", name: "AniDB", role: "identifiants", covers: [A], account: true, key: "requise", state: "écartée", note: "Écartée : conditions non lues et client à enregistrer.", limits: NP, licence: "conditions non lues", url: "https://anidb.net/" },
  { id: "jikan", name: "Jikan (MyAnimeList)", role: "dates et épisodes", covers: [A], account: false, key: "aucune", state: "écartée", note: "Écartée pour l'instant : n'a pas répondu à l'essai.", limits: NP, licence: "conditions non lues", url: "https://jikan.moe/" },
];

const countService = (service: string) =>
  (db.prepare(`SELECT COUNT(*) AS n FROM external_ids x JOIN series s ON s.id = x.series_id WHERE x.service = ? AND s.removed_at IS NULL AND ${sqlSeriePossedee()}`).get(service) as any).n as number;

/** Liste ordonnée de toutes les sources avec leur état et le nombre de séries reliées (aucun chemin ni adresse interne). */
export function listSources(): Source[] {
  const cache = cacheUpdatedAt();
  const shows = (db.prepare(`SELECT s.id,
    (SELECT CAST(value AS INTEGER) FROM external_ids WHERE series_id = s.id AND service = 'tvdb') AS tvdb_id,
    (SELECT CAST(value AS INTEGER) FROM external_ids WHERE series_id = s.id AND service = 'tmdb') AS tmdb_id,
    (SELECT value FROM external_ids WHERE series_id = s.id AND service = 'imdb') AS imdb_id
    FROM series s WHERE s.removed_at IS NULL AND ${sqlSeriePossedee()}`).all() as any[]);
  return DEFS.map((d) => {
    let state: SourceState = d.state ?? "active", linked = 0, updatedAt: string | null = null;
    if (d.id === "plex") linked = shows.length;
    else if (d.id === "betaseries") { state = getApiKey("betaseries") ? "active" : "désactivée"; linked = countService("betaseries"); }
    else if (d.id === "tvmaze" || d.id === "anilist") linked = countService(d.id);
    else if (d.id === "fribb") { state = cache ? "active" : "disponible"; updatedAt = cache; linked = knownCount(shows); }
    return { ...d, state, linked, updatedAt };
  });
}
