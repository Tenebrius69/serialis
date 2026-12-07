import { getShowById, Show } from "../../data/db";
import { ajouterDisponibleChez, buildAudits, type Access } from "../catalogue/catalog";
import { HttpError, logError } from "../../http/http";
import { plexJson } from "../../sources/fetch";
import { analyserSerieAmi, sourcePossedee } from "../plex/raccord-amis";
import { purgeThumbs, thumbUrl } from "../plex/plex";
import { auditerSerie, enrichirDepuisPlex } from "../../../core/audit-serie";
import { stockage } from "../../data/stockage-sqlite";
import * as tvmaze from "../../sources/tvmaze";
import * as betaseries from "../../sources/betaseries";
import * as anilist from "../../sources/anilist";
import { anilistEntriesOf } from "../catalogue/metadata";

async function loadEpisodes(show: Show, tracker: string | undefined, bsKey: string | null) {
  if (tracker === "anilist" && show.anilist_id) return (await anilist.fetchAnilistEpisodes(await anilistEntriesOf(show))).episodes;
  if (tracker === "betaseries" && bsKey) {
    const id = await betaseries.ensureBetaSeriesId(show, bsKey);
    return id ? betaseries.fetchAuditEpisodes(id, bsKey) : [];
  }
  const id = await tvmaze.ensureTvmazeId(show);
  return id ? tvmaze.fetchAuditEpisodes(id) : [];
}

/**
 * Relit la fiche Plex (voir core/audit-serie.ts) ; version serveur : réseau et base du PC.
 * Profil « possédé » (plexJson, texte non nettoyé) : toute série d'une source non possédée est refusée avant le moindre appel.
 */
export async function enrichFromPlex(show: Show, sUrl: string, sToken: string): Promise<string | null> {
  if (!sourcePossedee(show.source_id)) throw new HttpError(403, "Série d'un serveur partagé : lecture refusée");
  return enrichirDepuisPlex(stockage, { plexJson: (chemin) => plexJson(sUrl, chemin, sToken) }, show, () => purgeThumbs(show.id));
}

/**
 * Compare les épisodes du tracker avec ceux du serveur Plex (enchaînement dans core/audit-serie.ts ; ici : accès Plex, sites de dates, base du PC).
 * `persist` écrit le résultat dans episodes / episode_files ; sans persist, calcul en mémoire seulement.
 */
export async function performShowAudit(
  show: Show, access: Access | null,
  tracker: string | undefined, bsKey: string | null, persist = true, verrouPris = false,
) {
  // Séries d'amis : lues chez l'ami par le profil « ami » seulement (analyse-amis.ts) ; sans persist, pas de calcul en mémoire possible.
  if (!sourcePossedee(show.source_id)) {
    if (!persist) return null;
    await analyserSerieAmi(show, { tracker, bsKey, verrouPris, episodesSite: (wanted) => loadEpisodes(show, wanted, bsKey) });
    return buildAudits([getShowById(show.id)!])[0] ?? null;
  }
  const own = show.server_url && show.server_token && show.source_id ? { source_id: show.source_id, url: show.server_url, token: show.server_token } : null;
  const acc = own ?? access;
  if (!acc) return null;

  try {
    const sources = {
      plexJson: (chemin: string) => plexJson(acc.url, chemin, acc.token),
      episodesSite: (wanted: string | undefined) => loadEpisodes(show, wanted, bsKey),
    };
    const r = await auditerSerie(stockage, sources, show, acc.source_id, tracker, bsKey, persist,
      { urlAffiche: (x) => thumbUrl(x), surAfficheChangee: () => purgeThumbs(show.id) });
    if (!r) return null;
    return r.ecrit ? buildAudits([getShowById(show.id)!])[0] : ajouterDisponibleChez([r.audit])[0];
  } catch (e) {
    logError("Audit d'une série échoué", e);
    return null;
  }
}
