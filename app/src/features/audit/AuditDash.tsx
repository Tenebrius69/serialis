import { useCallback, useMemo, useRef, useState } from "react";
import { AudioLines, Captions, ChevronRight, FileQuestion, FileX2, Gauge, Layers, Link2, ListOrdered, MonitorDown, TriangleAlert, Wrench, X } from "lucide-react";
import type { AuditEpisode, IdentKind, Identification } from "../../shared/api";
import { plural } from "../../shared/labels";
import { ChezRow, Donut, Legend, Card, audioState, resNum, subState, type AF, type ARow } from "./AuditParts";
import { IdentRow, RelinkBox, TypesBox } from "../identification/IdentPane";
import { Info, Select, cx, goPage } from "../../shared/ui";
import { mode } from "../../shared/mode";

/** Saisons d'une série ayant des épisodes déjà sortis absents de Plex. */
const missingSeasons = (r: ARow) => r.s.seasons
  .map((x) => ({ n: x.season, miss: x.episodes.filter((e) => e.isAired && !e.isDownloaded).length, whole: x.episodes.some((e) => e.isAired) && !x.episodes.some((e) => e.isDownloaded) }))
  .filter((x) => x.miss > 0);

export type DashSort = "near" | "far" | "az";
/** Sujet à corriger choisi dans le tableau de bord ; null = séries en cours de complétion. */
export type IssueKey = "miss" | "whole" | "none" | "unlinked" | "numbering" | "doubtful" | "aud" | "unk" | "sub" | "lo" | "unread";
const IDENT: IssueKey[] = ["unlinked", "numbering", "doubtful"];
export const isIdentIssue = (k: IssueKey | null): k is IdentKind => !!k && IDENT.includes(k);

/** Épisode présent concerné par un sujet « qualité et langues ». */
const PRED: Partial<Record<IssueKey, (e: AuditEpisode) => boolean>> = {
  aud: (e) => audioState(e) === "no",
  unk: (e) => audioState(e) === "unk",
  sub: (e) => subState(e) === "no",
  lo: (e) => { const n = resNum(e.quality); return n > 0 && n < 1080; },
  unread: (e) => !e.streams_read,
};
interface SeasonHit { n: number; k: number; whole: boolean }
/** Saisons concernées par un sujet : épisodes manquants, ou épisodes présents vérifiant la condition. */
function hits(r: ARow, issue: IssueKey | null): SeasonHit[] {
  const t = issue ? PRED[issue] : undefined;
  if (!t) return missingSeasons(r).filter((x) => issue !== "whole" || (x.whole && x.n > 0)).map((x) => ({ n: x.n, k: x.miss, whole: x.whole }));
  return r.s.seasons.map((x) => { const l = x.episodes.filter((e) => e.isDownloaded), k = l.filter(t).length; return { n: x.season, k, whole: k > 0 && k === l.length }; }).filter((x) => x.k > 0);
}
const sum = (l: SeasonHit[]) => l.reduce((n, x) => n + x.k, 0);

/** Séries à afficher sous les thèmes : celles du sujet choisi, sinon celles en cours de complétion (un épisode présent et un manquant au moins). */
export function dashRows(rows: ARow[], issue: IssueKey | null, sort: DashSort): ARow[] {
  if (isIdentIssue(issue)) return [];
  const l = rows.map((r) => ({ r, k: sum(hits(r, issue)) })).filter(({ r, k }) => k > 0 && (issue === null ? r.down > 0 : issue === "whole" ? r.down > 0 : issue === "none" ? r.down === 0 : true));
  const az = (x: { r: ARow }, y: { r: ARow }) => x.r.s.title.localeCompare(y.r.s.title, "fr");
  return l.sort((x, y) => (sort === "az" ? 0 : sort === "near" ? x.k - y.k : y.k - x.k) || az(x, y)).map((x) => x.r);
}

const BUCKETS: [string, string, (p: number) => boolean][] = [
  ["Complètes", "bg-green-500", (p) => p === 1],
  ["Presque (75 % et plus)", "bg-[#F27D26]", (p) => p >= 0.75 && p < 1],
  ["À moitié (25 à 74 %)", "bg-amber-400", (p) => p >= 0.25 && p < 0.75],
  ["Peu commencées (moins de 25 %)", "bg-red-400", (p) => p > 0 && p < 0.25],
  ["Rien dans Plex", "bg-red-600", (p) => p === 0],
];

interface Issue { key: IssueKey; label: string; hint: string; n: number; icon: typeof Wrench }
type Tone = "red" | "violet" | "amber";
const TONE: Record<Tone, { bar: string; dot: string; icon: string; on: string; chip: string; chipFull: string; text: string }> = {
  red: { bar: "bg-red-500", dot: "bg-red-500/20 text-red-100", icon: "bg-red-500/15 text-red-400", on: "bg-red-500/15", chip: "bg-red-500/20 text-red-100", chipFull: "bg-red-500 text-zinc-950", text: "text-red-400" },
  violet: { bar: "bg-violet-400", dot: "bg-violet-400/20 text-violet-100", icon: "bg-violet-400/15 text-violet-300", on: "bg-violet-400/15", chip: "bg-violet-400/20 text-violet-100", chipFull: "bg-violet-400 text-zinc-950", text: "text-violet-300" },
  amber: { bar: "bg-amber-400", dot: "bg-amber-400/20 text-amber-100", icon: "bg-amber-400/15 text-amber-300", on: "bg-amber-400/15", chip: "bg-amber-400/20 text-amber-100", chipFull: "bg-amber-400 text-zinc-950", text: "text-amber-300" },
};

/** Grille du bas : autant de colonnes que la largeur le permet, 5 au plus, une seule sur téléphone. */
const GRID = "grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,max(17.5rem,(100%-3rem)/5)),1fr))]";
const GRID_IDENT = "grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,max(22rem,(100%-3rem)/5)),1fr))]";
/** Nombre de colonnes réellement affichées par une grille. */
function useCols(): [(el: HTMLElement | null) => void, number] {
  const [cols, setCols] = useState(1);
  const obs = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    obs.current?.disconnect(); obs.current = null;
    if (!el) return;
    const lire = () => setCols(Math.max(1, getComputedStyle(el).gridTemplateColumns.split(" ").length));
    lire();
    obs.current = new ResizeObserver(lire); obs.current.observe(el);
  }, []);
  return [ref, cols];
}
/** Taille d'une tranche : toujours des rangées complètes. */
const pageOf = (cols: number) => (cols >= 4 ? 20 : cols === 3 ? 12 : 10);

/** Tableau de bord de l'Audit : état de la collection, choses à corriger en trois thèmes, et dessous les séries concernées. */
export function AuditDash({ rows, ident, list, issue, setIssue, sort, setSort, canAct, onOpen, onFilter, onIdent, onLink, onSheet, onDone }: {
  rows: ARow[]; ident: Identification | null; list: ARow[]; issue: IssueKey | null; setIssue: (k: IssueKey | null) => void;
  sort: DashSort; setSort: (s: DashSort) => void; canAct: boolean;
  onOpen: (id: number) => void; onFilter: (p: Partial<AF>) => void; onIdent: (k: IdentKind) => void; onLink: (id: number) => void; onSheet: (id: number) => void; onDone: () => void;
}) {
  const [pages, setPages] = useState(1);
  const [grille, nCols] = useCols();
  const limit = pages * pageOf(nCols);
  const bas = useRef<HTMLElement>(null);
  const d = useMemo(() => {
    const out = rows.filter((r) => r.aired > 0);
    const eps = rows.reduce((a, r) => { a.down += r.down; a.miss += r.missing; a.total += r.s.seasons.reduce((n, x) => n + x.episodes.length, 0); a.aired += r.aired; return a; }, { down: 0, miss: 0, total: 0, aired: 0 });
    const n = (k: IssueKey) => dashRows(rows, k, "az").length;
    const amber = new Set((["aud", "unk", "sub", "lo", "unread"] as IssueKey[]).flatMap((k) => dashRows(rows, k, "az").map((r) => r.s.id)));
    return {
      out, eps, buckets: BUCKETS.map(([, , t]) => out.filter((r) => t(r.down / r.aired)).length),
      whole: rows.reduce((a, r) => a + (r.down > 0 ? hits(r, "whole").length : 0), 0),
      miss: n("miss"), wholeN: n("whole"), none: n("none"), aud: n("aud"), unk: n("unk"), sub: n("sub"), lo: n("lo"), unreadN: n("unread"),
      unread: rows.reduce((a, r) => a + r.unread, 0), amber: amber.size,
    };
  }, [rows]);
  const c = ident?.counts;
  const themes: { tone: Tone; title: string; sub: string; icon: typeof Wrench; total: number; issues: Issue[]; off?: string }[] = [
    { tone: "red", title: "Fichiers manquants", sub: "épisodes sortis, absents de Plex", icon: TriangleAlert, total: d.miss, issues: [
      { key: "miss", label: "Épisodes manquants", hint: `${plural(d.eps.miss, "épisode")} à récupérer`, n: d.miss, icon: TriangleAlert },
      { key: "whole", label: "Saisons entières", hint: `${plural(d.whole, "saison")}, séries commencées`, n: d.wholeN, icon: Layers },
      { key: "none", label: "Rien dans Plex", hint: "aucun épisode présent", n: d.none, icon: FileX2 },
    ] },
    { tone: "violet", title: "Identification", sub: "liens avec TVMaze, TMDB, IMDb…", icon: Link2, total: ident?.items.length ?? 0, off: ident ? undefined : "Indisponible pour l'instant.", issues: [
      { key: "unlinked", label: "Non reliées", hint: "aucun site de dates trouvé", n: c?.unlinked ?? 0, icon: Link2 },
      { key: "numbering", label: "Numérotation", hint: "saisons inconnues du site", n: c?.numbering ?? 0, icon: ListOrdered },
      { key: "doubtful", label: "Liaisons douteuses", hint: "peut-être la mauvaise série", n: c?.doubtful ?? 0, icon: FileQuestion },
    ] },
    { tone: "amber", title: "Qualité et langues", sub: "fichiers présents à améliorer", icon: MonitorDown, total: d.amber, issues: [
      { key: "aud", label: "Sans audio français", hint: "au moins un épisode", n: d.aud, icon: AudioLines },
      { key: "unk", label: "Langue audio inconnue", hint: "non renseignée", n: d.unk, icon: AudioLines },
      { key: "sub", label: "Sans sous-titres français", hint: "au moins un épisode", n: d.sub, icon: Captions },
      { key: "lo", label: "Qualité sous 1080", hint: "au moins un épisode", n: d.lo, icon: MonitorDown },
      { key: "unread", label: "Pas encore analysés", hint: plural(d.unread, "fichier"), n: d.unreadN, icon: Wrench },
    ] },
  ];
  const th = themes.find((t) => t.issues.some((i) => i.key === issue)), cur = th?.issues.find((i) => i.key === issue);
  const items = isIdentIssue(issue) ? (ident?.items ?? []).filter((i) => i.kinds.includes(issue)) : [];
  const nList = isIdentIssue(issue) ? items.length : list.length;
  const max = Math.max(1, ...d.buckets);
  const pick = (k: IssueKey) => {
    setPages(1); setIssue(issue === k ? null : k);
    if (issue === k) return;
    // Amène la liste à l'écran (téléphone) ; défilement fait par la page, il ne cache pas l'en-tête.
    requestAnimationFrame(() => {
      const el = bas.current, page = el?.closest<HTMLElement>("main > div");
      if (!el || !page) return;
      const haut = el.getBoundingClientRect().top - page.getBoundingClientRect().top, avant = page.scrollTop;
      if (haut > page.clientHeight * 0.7) { page.scrollTop += haut - 80; if (page.scrollTop !== avant) page.dataset.auto = ""; }
    });
  };
  const open: { label: string; go: () => void } | null = !issue ? null
    : isIdentIssue(issue) ? { label: "Ouvrir dans Identification", go: () => onIdent(issue) }
    : issue === "unread" && !mode.autonome ? { label: "Lire les pistes (Outils)", go: () => goPage("tools") }
    : issue === "miss" ? { label: "Ouvrir dans Épisodes", go: () => onFilter({ ep: "missing" }) }
    : issue === "aud" || issue === "unk" ? { label: "Ouvrir dans Épisodes", go: () => onFilter({ aud: issue === "aud" ? "no" : "unk" }) }
    : issue === "sub" ? { label: "Ouvrir dans Épisodes", go: () => onFilter({ sub: "no" }) }
    : issue === "lo" ? { label: "Ouvrir dans Épisodes", go: () => onFilter({ res: "lo" }) } : null;
  return (
    <div className="space-y-4">
      <Card look="page" title="Ma collection" icon={Gauge} info="Épisodes déjà sortis présents dans Plex, pour toutes les séries contrôlées. Les séries pas encore diffusées ne sont pas classées.">
        <div className="grid grid-cols-1 gap-4 pc:grid-cols-[minmax(260px,auto)_1fr] pc:items-center pc:gap-8">
          <div className="flex items-center gap-4">
            <Donut present={d.eps.down} missing={d.eps.miss} future={Math.max(d.eps.total - d.eps.aired, 0)} />
            <div className="min-w-0 flex-1">
              <p className="text-balance text-sm font-bold text-zinc-100">{d.buckets[0]} {d.buckets[0] > 1 ? "séries complètes" : "série complète"} sur {d.out.length} déjà diffusée{d.out.length > 1 ? "s" : ""}</p>
              <ul className="mt-1 space-y-0.5 text-xs">
                <Legend color="bg-[#F27D26]" label="Présents" n={d.eps.down} />
                <Legend color="bg-red-500" label="Manquants" n={d.eps.miss} strong={d.eps.miss > 0} />
                {d.eps.total > d.eps.aired && <Legend color="bg-zinc-600" label="À venir" n={d.eps.total - d.eps.aired} />}
              </ul>
            </div>
          </div>
          <ul className="grid grid-cols-1 gap-x-6 gap-y-2 pc:grid-cols-5">
            {BUCKETS.map(([l, cls], i) => (
              <li key={l} className="text-xs pc:flex pc:flex-col pc:justify-end">
                <span className="flex items-baseline justify-between gap-2"><span className="text-zinc-300">{l}</span><b className="tabular-nums text-zinc-100">{d.buckets[i]}</b></span>
                <span className="mt-1 block h-2 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true"><span className={cx("block h-full rounded-full", cls)} style={{ width: `${(d.buckets[i] / max) * 100}%` }} /></span>
              </li>
            ))}
          </ul>
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-4 pc:grid-cols-3">
        {themes.map((t) => {
          const T = TONE[t.tone], l = t.issues.filter((i) => i.n > 0);
          return (
            <section key={t.tone} aria-label={t.title} className="rounded-3xl bg-zinc-900/70 p-4">
              <div className="mb-2 flex items-center gap-3">
                <span aria-hidden="true" className={cx("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", T.icon)}><t.icon className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1"><h2 className={cx("text-base font-bold leading-5", T.text)}>{t.title}</h2><p className="text-xs leading-4 text-zinc-400 pc:truncate">{t.sub}</p></div>
                <span className={cx("shrink-0 text-right text-xs text-zinc-400")}><b className="block text-xl leading-6 tabular-nums text-zinc-100">{t.total}</b>{t.total > 1 ? "séries" : "série"}</span>
              </div>
              {t.off ? <p className="py-3 text-xs text-zinc-400">{t.off}</p> : l.length === 0 ? <p className="py-3 text-xs text-green-400">Rien à corriger.</p> : (
                <ul className="-mx-2 space-y-1">
                  {l.map((i) => (
                    <li key={i.key}>
                      <button type="button" aria-pressed={issue === i.key} onClick={() => pick(i.key)} aria-label={`${i.label} : ${plural(i.n, "série")}. ${i.hint}. ${issue === i.key ? "Retirer ce filtre" : "Filtrer la liste"}`}
                        className={cx("flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", issue === i.key ? T.on : "hover:bg-zinc-800/60")}>
                        <span aria-hidden="true" className={cx("flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums", issue === i.key ? T.chipFull : T.dot)}>{i.n}</span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100"><i.icon className={cx("h-3.5 w-3.5 shrink-0 tel:hidden", T.text)} aria-hidden="true" /><span className="min-w-0 truncate">{i.label}</span></span>
                          <span className="block truncate text-xs text-zinc-400">{i.hint}</span>
                          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true"><span className={cx("block h-full rounded-full", T.bar)} style={{ width: `${Math.min(100, Math.max(2, (i.n / Math.max(rows.length, 1)) * 100))}%` }} /></span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {t.tone === "violet" && ident && <RelinkBox n={c?.unlinked ?? 0} onDone={onDone} className="mt-3" />}
              {t.tone === "violet" && ident && <TypesBox n={ident.pendingTypes ?? 0} onDone={onDone} className="mt-2" />}
            </section>
          );
        })}
      </div>
      <section ref={bas} aria-label={cur ? `Séries : ${cur.label}` : "Séries en cours de complétion"}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className={cx("flex items-center gap-2 text-base font-bold tel:w-full tel:px-1", th ? TONE[th.tone].text : "text-zinc-100")}>{cur ? cur.label : "En cours de complétion"}
            <span aria-live="polite" className={cx("rounded-full px-2.5 text-xs leading-6 tabular-nums", th ? TONE[th.tone].chip : "bg-[#F27D26]/20 text-[#F27D26]")}>{nList}</span>
            {!isIdentIssue(issue) && <Info sujet="Pastilles de saisons">Chaque pastille est une saison ; le petit nombre est celui des épisodes concernés. Pastille pleine : toute la saison est concernée.</Info>}
          </h2>
          {cur && <button type="button" onClick={() => setIssue(null)} className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-zinc-800/80 px-3 text-xs text-zinc-200 hover:text-[#F27D26] tel:min-h-11"><X className="h-3 w-3" aria-hidden="true" />Retirer le filtre</button>}
          {open && <button type="button" onClick={open.go} className="inline-flex min-h-8 items-center gap-1 text-xs text-zinc-300 underline-offset-2 hover:text-[#F27D26] hover:underline tel:min-h-11">{open.label}<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></button>}
          {nList > 1 && !isIdentIssue(issue) && (
            <Select aria-label="Trier les séries" value={sort} onChange={(e) => { setSort(e.target.value as DashSort); setPages(1); }} className="ml-auto min-w-0 tel:ml-0 tel:min-h-11 rounded-full border-transparent bg-zinc-900 tel:px-3">
              <option value="near">Les plus rapides à corriger</option><option value="far">Les plus touchées d'abord</option><option value="az">De A à Z</option>
            </Select>
          )}
        </div>
        {nList === 0 ? <p className="rounded-2xl bg-zinc-900/70 p-4 text-sm text-zinc-300">{cur ? "Aucune série concernée." : "Aucune série en cours de complétion."}</p>
          : isIdentIssue(issue) ? <ul key="ident" ref={grille} className={GRID_IDENT}>{items.slice(0, limit).map((i) => <IdentRow key={i.id} i={i} canAct={canAct} onLink={onLink} onSheet={onSheet} />)}</ul>
          : <ul key="series" ref={grille} className={GRID}>{list.slice(0, limit).map((r) => <li key={r.s.id} className="min-w-0"><ProgressRow r={r} issue={issue} tone={th?.tone ?? "red"} onOpen={onOpen} /></li>)}</ul>}
        {nList > limit && <div className="mt-3 flex justify-center"><button type="button" onClick={() => setPages((n) => n + 1)} className="inline-flex min-h-11 items-center rounded-full bg-zinc-800/80 px-5 text-xs font-semibold text-zinc-200 hover:text-[#F27D26]">Afficher plus ({nList - limit} restantes)</button></div>}
      </section>
    </div>
  );
}

const CHIPS = 8;
function ProgressRow({ r, issue, tone, onOpen }: { r: ARow; issue: IssueKey | null; tone: Tone; onOpen: (id: number) => void }) {
  const T = TONE[tone], se = hits(r, issue), k = sum(se), files = !!issue && !!PRED[issue];
  const present = files ? r.s.seasons.reduce((n, x) => n + x.episodes.filter((e) => e.isDownloaded).length, 0) : 0;
  const total = files ? present : r.aired, pct = (n: number) => ({ width: `${(n / Math.max(total, 1)) * 100}%` });
  const what = files ? `${plural(k, "épisode")} sur ${present} ${present > 1 ? "présents" : "présent"}` : plural(issue === "whole" ? k : r.missing, "manquant");
  return (
    <button type="button" onClick={() => onOpen(r.s.id)} aria-label={`${r.s.title} : ${what} (${se.map((x) => `${x.n === 0 ? "spéciaux" : `saison ${x.n}`} : ${x.k}`).join(", ")})`}
      className="flex h-full w-full flex-col gap-2 rounded-2xl bg-zinc-900/70 px-4 py-3 text-left transition-shadow duration-150 hover:ring-1 hover:ring-[#F27D26]/70 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">
      <span className="flex w-full items-baseline gap-2" aria-hidden="true">
        <span className="min-w-0 truncate text-sm font-bold text-zinc-100" title={r.s.title}>{r.s.title}<ChezRow chez={r.chez} /></span>
        <span className="ml-auto shrink-0 text-xs tabular-nums text-zinc-300"><b className={cx("text-sm", files ? T.text : "text-zinc-100")}>{files ? k : r.down}</b> / {total}</span>
      </span>
      <span className="flex w-full items-center gap-3" aria-hidden="true">
        <span className="flex h-2 min-w-0 flex-1 gap-0.5 overflow-hidden rounded-full bg-zinc-800">
          {files ? <span className={cx("rounded-full", T.bar)} style={pct(k)} /> : <>{r.down > 0 && <span className="rounded-full bg-[#F27D26]" style={pct(r.down)} />}{r.missing > 0 && <span className="rounded-full bg-red-500" style={pct(r.missing)} />}</>}
        </span>
        {!files && <span className={cx("shrink-0 text-xs", T.text)}>{what}</span>}
      </span>
      <span className="flex flex-wrap gap-x-2.5 gap-y-2 pt-1" aria-hidden="true">
        {se.slice(0, CHIPS).map((x) => (
          <span key={x.n} className={cx("relative flex h-9 min-w-9 items-center justify-center rounded-full px-1 text-xs font-bold", x.whole ? T.chipFull : T.chip)}>
            {x.n === 0 ? "SP" : `S${x.n}`}
            <span className="absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full bg-zinc-100 px-1 text-center text-xs font-bold leading-[18px] text-zinc-950">{x.k}</span>
          </span>
        ))}
        {se.length > CHIPS && <span className="flex h-9 items-center rounded-full bg-zinc-800 px-3 text-xs font-bold text-zinc-200">+{se.length - CHIPS}</span>}
      </span>
    </button>
  );
}
