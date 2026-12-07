// Identification des séries (liaison au site de dates) : calcul pur sur les lignes lues par `Stockage.donneesIdentification()`.
// Reprend à l'identique l'ancienne requête agrégée SQL_IDENT du serveur.

import type { DonneesIdent } from "./stockage";

/** Ligne agrégée d'une série (mêmes noms que l'ancienne requête). */
export interface LigneIdent {
  id: number; rating_key: string; title: string; year: number | null; thumb: string | null; kind: string | null; section_title: string | null;
  confirmed_sig: string | null; link_key: string | null; anim: boolean; has_tvmaze: boolean; linked: boolean; has_ids: boolean;
  site_first_year: number | null; files_total: number; files_matched: number; plex_only: string | null;
}

const SERVICES_LIAISON = ["tvmaze", "betaseries", "anilist"];
const SERVICES_IDS = ["tvdb", "imdb"];
const CATEGORIES_ANIM = ["anime", "animation", "animé"];

/** Comme `lower()` de SQLite : seules les lettres ASCII passent en minuscules. */
const minusculesAscii = (t: string) => t.replace(/[A-Z]/g, (c) => c.toLowerCase());

function groupePar<T>(lignes: T[], cle: (l: T) => number): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const l of lignes) { const k = cle(l); const g = m.get(k); if (g) g.push(l); else m.set(k, [l]); }
  return m;
}

/** Une ligne par série active, dans l'ordre fourni par le stockage. */
export function lignesIdentification(d: DonneesIdent): LigneIdent[] {
  const ext = groupePar(d.externes, (x) => x.series_id);
  const cats = groupePar(d.categories, (x) => x.series_id);
  const eps = groupePar(d.episodes, (x) => x.series_id);
  return d.series.map((s) => {
    const externes = ext.get(s.id) ?? [];
    const liens = externes.filter((x) => SERVICES_LIAISON.includes(x.service)).sort((a, b) => (a.service < b.service ? -1 : a.service > b.service ? 1 : 0));
    const lignes = eps.get(s.id) ?? [];
    const suivies = lignes.filter((e) => e.tracked);
    const saisonsSuivies = new Set(suivies.map((e) => e.season_number));
    const dates = suivies.filter((e) => e.date != null).map((e) => String(e.date).slice(0, 4));
    const premiere = dates.length ? dates.reduce((a, b) => (b < a ? b : a)) : null;
    const seulementPlex = [...new Set(lignes.filter((e) => e.files > 0 && !saisonsSuivies.has(e.season_number)).map((e) => e.season_number))].sort((a, b) => a - b);
    const sectionAnim = s.section_title != null && minusculesAscii(s.section_title).includes("anim");
    const categorieAnim = (cats.get(s.id) ?? []).some((c) => CATEGORIES_ANIM.includes(minusculesAscii(c.name)));
    return {
      id: s.id, rating_key: s.rating_key, title: s.title, year: s.year, thumb: s.thumb, kind: s.kind, section_title: s.section_title,
      confirmed_sig: s.confirmed_sig,
      link_key: liens.length ? liens.map((x) => `${x.service}:${x.value}`).join(",") : null,
      anim: sectionAnim || categorieAnim,
      has_tvmaze: externes.some((x) => x.service === "tvmaze"),
      linked: liens.length > 0,
      has_ids: externes.some((x) => SERVICES_IDS.includes(x.service)),
      site_first_year: premiere == null ? null : (parseInt(premiere, 10) || 0),
      files_total: lignes.reduce((n, e) => n + e.files, 0),
      files_matched: suivies.reduce((n, e) => n + e.files, 0),
      plex_only: seulementPlex.length ? seulementPlex.join(",") : null,
    };
  });
}

export type IdentKind = "unlinked" | "numbering" | "doubtful";

export interface IdentItem {
  id: number; rating_key: string; title: string; year: number | null; thumb: string | null; section_title: string | null;
  kinds: IdentKind[]; reasons: string[]; hasIds: boolean; plexOnlySeasons: number[]; siteFirstYear: number | null;
}
type Counts = Record<IdentKind, number>;

const TYPE_FR: Record<string, string> = {
  Scripted: "une série jouée par des acteurs (peut-être l'adaptation en prise de vues réelles)", Reality: "une télé-réalité", Documentary: "un documentaire",
  "Talk Show": "un talk-show", Variety: "une émission de variétés", "Game Show": "un jeu télévisé", News: "un programme d'information", Sports: "du sport", "Panel Show": "une émission",
};
const pluriel = (n: number, un: string, plus: string) => (n > 1 ? plus : un);
/** Signature d'une liaison à vérifier : si la liaison ou les raisons changent, la confirmation ne vaut plus. */
export const signature = (r: any, kinds: IdentKind[], only: number[]) => [r.link_key, kinds.join("+"), r.year, r.site_first_year, r.kind, only.join(",")].join("|");

/** Identification : séries à relier, saisons hors site, liaisons douteuses (calcul pur, comptes des seules séries non confirmées). */
export function construireIdentification(lignes: LigneIdent[], urlAffiche: (r: LigneIdent) => string | null): { counts: Counts; items: IdentItem[]; confirmedItems: IdentItem[]; pendingTypes: number } {
  let pendingTypes = 0;
  const counts: Record<IdentKind, number> = { unlinked: 0, numbering: 0, doubtful: 0 };
  const items: IdentItem[] = [], confirmedItems: IdentItem[] = [];
  for (const r of lignes) {
    const kinds: IdentKind[] = [], reasons: string[] = [];
    const only: number[] = r.plex_only ? String(r.plex_only).split(",").map(Number) : [];
    if (!r.linked) {
      kinds.push("unlinked");
      reasons.push(r.has_ids ? "Pas encore reliée au site de dates, mais Plex donne de quoi la retrouver." : "Pas encore reliée au site de dates.");
    } else {
      if (only.length) {
        kinds.push("numbering");
        reasons.push(`${pluriel(only.length, "La saison", "Les saisons")} ${only.join(", ")} ${pluriel(only.length, "existe", "existent")} dans Plex mais pas sur le site de dates.`);
      }
      const gap = r.year && r.site_first_year ? Math.abs(r.year - r.site_first_year) : 0;
      const orphan = r.files_total > 0 && r.files_matched === 0;
      if (r.anim && r.has_tvmaze && !r.kind) pendingTypes++;
      const notAnim = !!r.anim && !!r.has_tvmaze && !!r.kind && r.kind !== "Animation";
      if (gap >= 2 || orphan || notAnim) {
        kinds.push("doubtful");
        if (notAnim) reasons.push(`Plex la range en animation, mais le site de dates indique ${TYPE_FR[r.kind!] ?? `« ${r.kind} »`}.`);
        if (gap >= 2) reasons.push(`Plex indique ${r.year}, le site de dates ${r.site_first_year} : est-ce la bonne série ?`);
        if (orphan) reasons.push("Aucun de vos fichiers ne correspond à un épisode du site de dates.");
      }
    }
    if (!kinds.length) continue;
    const ok = !kinds.includes("unlinked") && r.confirmed_sig === signature(r, kinds, only);
    if (!ok) for (const k of kinds) counts[k]++;
    (ok ? confirmedItems : items).push({
      id: r.id, rating_key: r.rating_key, title: r.title, year: r.year ?? null, thumb: urlAffiche(r),
      section_title: r.section_title ?? null, kinds, reasons, hasIds: !!r.has_ids, plexOnlySeasons: only, siteFirstYear: r.site_first_year ?? null,
    });
  }
  return { counts, items, confirmedItems, pendingTypes };
}
