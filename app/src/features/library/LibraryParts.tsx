import { plural, texteAmi } from "../../shared/labels";
import { createContext, memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Star, Check, ChevronDown, Film, FilterX, ExternalLink, MapPin, RefreshCw, X } from "lucide-react";
import type { Show } from "../../shared/api";
import { Info, Modal, cx } from "../../shared/ui";
import { plain } from "../planning/PlanningParts";
import { STATUS_ORDER, statusLabel } from "../../shared/labels";

// ---------- Données dérivées (calculées une seule fois par série) ----------
export interface Row { s: Show; st: string; tl: string; miss: number; linked: boolean; idx: number }

function missingCount(s: Show): number {
  if (typeof s.missing_count === "number") return s.missing_count;
  const a = (s as any).audit_data;
  if (!a) return 0;
  try {
    const d = typeof a === "string" ? JSON.parse(a) : a;
    return d.seasons.flatMap((x: any) => x.episodes).filter((e: any) => e.isAired && !e.isDownloaded).length;
  } catch { return 0; }
}
export const toRows = (list: Show[]): Row[] =>
  list.map((s, idx) => ({ s, st: statusLabel(s.status), tl: s.title.toLowerCase(), miss: missingCount(s), linked: !!(s.tvmaze_id || s.betaseries_id || s.anilist_id), idx }));

// ---------- Filtres ----------
export type Vue = "all" | "favorites" | "recent" | "unlinked" | "missing";
export type Multi = "source" | "section" | "category" | "status" | "presence";
export interface Facets { q: string; vue: Vue; source: string[]; section: string[]; category: string[]; status: string[]; presence: string[] }
export const NO_FACETS: Facets = { q: "", vue: "all", source: [], section: [], category: [], status: [], presence: [] };
export const FACET_KEY = "psp.library.filters";
export const VUES: [Vue, string][] = [["all", "Tous"], ["favorites", "Favoris"], ["recent", "Récent"], ["unlinked", "Non liées"], ["missing", "Manquants"]];
export const PRESENCE: [string, string][] = [["present", "Dans Plex"], ["gone", "Disparue de Plex"]];
export const SORTS: [string, string][] = [["added", "Ajout récent"], ["az", "Titre A-Z"], ["za", "Titre Z-A"], ["year", "Année"], ["missing", "Plus de manquants"]];

/** Relit les filtres mémorisés (ancien format : chaînes -> tableaux ; valeur invalide -> défaut). */
export function normalizeFacets(raw: any): Facets {
  const r = raw && typeof raw === "object" ? raw : {};
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : typeof v === "string" && v ? [v] : []);
  const vue = r.vue ?? r.filter;
  return {
    q: typeof r.q === "string" ? r.q : "",
    vue: ["all", "favorites", "recent", "unlinked", "missing"].includes(vue) ? vue : "all",
    source: arr(r.source), section: arr(r.section), category: arr(r.category), status: arr(r.status), presence: arr(r.presence),
  };
}
export const isActive = (f: Facets) => !!(f.q.trim() || f.vue !== "all" || f.source.length || f.section.length || f.category.length || f.status.length || f.presence.length);
export const activeCount = (f: Facets) => (f.vue !== "all" ? 1 : 0) + f.source.length + f.section.length + f.category.length + f.status.length + f.presence.length;

const GETTERS: Record<Multi, (r: Row) => string[]> = {
  source: (r) => (r.s.source_name ? [r.s.source_name] : []),
  section: (r) => (r.s.section_title ? [r.s.section_title] : []),
  category: (r) => r.s.categories ?? [],
  status: (r) => [r.st],
  presence: (r) => [r.s.removed_at ? "gone" : "present"],
};
export const MULTI: Multi[] = ["source", "section", "category", "status", "presence"];
export const valuesOf = (r: Row, k: Multi) => GETTERS[k](r);

/** Applique les filtres (OU dans une famille, ET entre familles) sauf `skip` ; « Récent » est appliqué à part. */
export function applyFacets(rows: Row[], f: Facets, skip?: Multi | "vue"): Row[] {
  let l = rows;
  const q = f.q.trim().toLowerCase();
  if (q) l = l.filter((r) => r.tl.includes(q));
  // Séries d'amis : hors de « ma collection » (comptes, statistiques) tant qu'aucun serveur n'est choisi dans le filtre « Serveur ».
  if (skip !== "source" && !f.source.length) l = l.filter((r) => !r.s.partage);
  for (const k of MULTI) if (k !== skip && f[k].length) l = l.filter((r) => GETTERS[k](r).some((v) => f[k].includes(v)));
  if (skip !== "vue") {
    if (f.vue === "unlinked") l = l.filter((r) => !r.linked);
    if (f.vue === "missing") l = l.filter((r) => r.miss > 0);
    if (f.vue === "favorites") l = l.filter((r) => !!r.s.favorite);
  }
  return l;
}

export const STATUS_DOT: Record<string, string> = { "En cours": "bg-emerald-500", "Terminée": "bg-zinc-500", "À venir": "bg-sky-500", "Annulée": "bg-red-500", "Inconnue": "bg-zinc-700 ring-1 ring-zinc-500" };
const Dot = ({ st }: { st: string }) => <span aria-hidden="true" className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-full", STATUS_DOT[st] ?? STATUS_DOT["Inconnue"])} />;

export interface Counts { kinds: Record<Vue, number>; opts: Record<Multi, [string, string, number][]>; amis?: boolean }

// ---------- Panneau de filtres ----------
/** Présent dans le tiroir du téléphone : catégories repliées, une seule ouverte à la fois. */
const Fold = createContext<{ open: string | null; setOpen: (id: string | null) => void } | null>(null);
export function FoldGroups({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  return <Fold.Provider value={{ open, setOpen }}>{children}</Fold.Provider>;
}
/** Une ligne cochée se signale à sa catégorie, qui l'affiche en résumé quand elle est repliée. */
const ReportRow = createContext<((id: string, label: string | null) => void) | null>(null);
const NEUTRES = ["Tous", "Toutes", "Peu importe"];
export function FacetRow({ label, count, on, onClick, dot, resume = label }: { label: string; resume?: string; count: number; on: boolean; onClick: () => void; dot?: string }) {
  const rep = useContext(ReportRow), id = useId();
  useEffect(() => { if (!rep || !on) return; rep(id, resume); return () => rep(id, null); }, [rep, on, id, resume]);
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cx("flex min-h-8 w-full items-center gap-2 px-1.5 py-1 text-left text-xs transition-colors hover:text-[#F27D26] tel:min-h-11 rounded-xl tel:px-2 hover:bg-zinc-800", on ? "text-[#F27D26]" : count === 0 ? "text-zinc-400" : "text-zinc-300")}>
      <span aria-hidden="true" className={cx("flex h-3.5 w-3.5 shrink-0 items-center justify-center border tel:h-[18px] tel:w-[18px] rounded-md", on ? "border-[#F27D26] bg-[#F27D26] text-zinc-950" : "border-zinc-600")}>{on && <Check className="h-3 w-3" strokeWidth={3} />}</span>
      {dot && <Dot st={dot} />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-xs tabular-nums text-zinc-400">{count}</span>
    </button>
  );
}
export function Group({ title, children, info, resume }: { title: string; children: React.ReactNode; info?: React.ReactNode; resume?: string[] }) {
  const fold = useContext(Fold), id = useId();
  const open = fold?.open === id;
  const box = useRef<HTMLElement>(null);
  // La catégorie au-dessus vient de se replier : garde le titre touché à l'écran.
  useLayoutEffect(() => {
    const el = box.current, tiroir = el?.closest<HTMLElement>("aside");
    if (!open || !el || !tiroir) return;
    const haut = el.getBoundingClientRect().top - tiroir.getBoundingClientRect().top;
    if (haut < 0) tiroir.scrollTop += haut;
  }, [open]);
  const [sel, setSel] = useState<Record<string, string>>({});
  const rep = useCallback((k: string, l: string | null) => setSel((s) => { const n = { ...s }; if (l === null) delete n[k]; else n[k] = l; return n; }), []);
  if (!fold) return (
  <section className="mb-4 border-t border-zinc-800 pt-2.5 first-of-type:border-t-0 first-of-type:pt-0"><h3 className="mb-1.5 flex items-center gap-1.5 border-l-2 border-[#F27D26] pl-1.5 text-xs font-bold uppercase tracking-wider text-zinc-100">{title}{info && <Info sujet={title}>{info}</Info>}</h3>{children}</section>
  );
  const choix = [...Object.values(sel), ...(resume ?? [])].filter((l) => !NEUTRES.includes(l));
  return (
    <section ref={box} className="mb-2 shrink-0 rounded-2xl bg-zinc-900/70 px-3">
      <div className="flex items-center gap-1">
        <h3 className="min-w-0 flex-1">
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => fold.setOpen(open ? null : id)}
            className="flex min-h-12 w-full items-center gap-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">
            <ChevronDown aria-hidden="true" className={cx("h-4 w-4 shrink-0 text-[#F27D26] transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold uppercase tracking-wider text-zinc-100">{title}</span>
              {choix.length > 0 && <span className="block truncate text-xs text-[#F27D26]">{choix.join(", ")}</span>}
            </span>
          </button>
        </h3>
        {info && <Info sujet={title}>{info}</Info>}
      </div>
      <div id={id} hidden={!open} className="pb-3"><ReportRow.Provider value={rep}>{children}</ReportRow.Provider></div>
    </section>
  );
}
/** Pied de la feuille : « Effacer » (grisé sans filtre) et « Voir les résultats (N) » ; les filtres s'appliquent dès qu'on les touche. */
export const DrawerFoot = ({ n, nRes, onReset, onClose }: { n: number; nRes: number; onReset: () => void; onClose: () => void }) => (
  <div className="flex shrink-0 gap-2 border-t border-zinc-800/60 p-3">
    <button type="button" onClick={onReset} disabled={n === 0}
      className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-zinc-800/80 text-xs font-semibold text-zinc-100 hover:bg-zinc-800 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] disabled:text-zinc-500 disabled:hover:text-zinc-500"><FilterX className="h-4 w-4 text-[#F27D26]" aria-hidden="true" />Effacer{n ? ` (${n})` : ""}</button>
    <button type="button" onClick={onClose}
      className="inline-flex min-h-12 flex-[1.6] items-center justify-center rounded-full bg-[#F27D26] px-3 text-xs font-bold text-zinc-950 hover:bg-[#F27D26]/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F27D26]">Voir les résultats ({nRes})</button>
  </div>
);

export function FilterPanel({ f, counts, toggle, setVue, onClose, onReset, drawer, extra, nRes }: {
  f: Facets; counts: Counts; toggle: (k: Multi, v: string) => void; setVue: (v: Vue) => void; onClose: () => void; onReset: () => void; drawer: boolean; extra?: React.ReactNode; nRes: number;
}) {
  const titles: Record<Multi, string> = { source: counts.amis ? "Serveur" : "Source", section: "Section", category: "Catégorie", status: "Statut", presence: "Présence" };
  const body = (
    <>
      {extra}
      <Group title="Vue" info={<><b className="text-zinc-100">Récent</b> : les 20 dernières séries ajoutées.<br /><b className="text-zinc-100">Non liées</b> : séries que TVMaze et BetaSeries ne reconnaissent pas, donc sans dates de sortie.<br /><b className="text-zinc-100">Manquants</b> : séries dont il manque des épisodes déjà sortis.</>}>
        {VUES.map(([k, l]) => <FacetRow key={k} label={l} count={counts.kinds[k]} on={f.vue === k} onClick={() => setVue(k)} />)}
      </Group>
      {MULTI.map((k) => counts.opts[k].length > 0 && (
        <Group key={k} title={titles[k]} info={k === "presence" ? <><b className="text-zinc-100">Disparue de Plex</b> : la série n'existe plus sur votre serveur, mais elle reste dans votre liste.</> : undefined}>
          {counts.opts[k].map(([v, l, n]) => <FacetRow key={v} label={l} count={n} on={f[k].includes(v)} onClick={() => toggle(k, v)} dot={k === "status" ? v : undefined} />)}
        </Group>
      ))}
    </>
  );
  if (!drawer) return <aside aria-label="Filtres" className="sticky top-14 max-h-[calc(100dvh-8rem)] w-[190px] shrink-0 self-start overflow-y-auto overscroll-contain pr-1">{body}</aside>;
  return (<Modal title="Filtres" onClose={onClose} form footer={<DrawerFoot n={activeCount(f)} nRes={nRes} onReset={onReset} onClose={onClose} />}><FoldGroups>{body}</FoldGroups></Modal>);
}

// ---------- Cartes ----------
interface CardProps { r: Row; onOpen: (s: Show) => void; onSync: (s: Show) => void; chez?: boolean }
/** Pastille « chez X » : nom reçu d'un ami affiché en texte seulement, sans lien. */
const Chez = ({ s, cls }: { s: Show; cls: string }) => <span title={`Chez ${texteAmi(s.source_name)}`} className={cx("inline-flex max-w-full items-center rounded-full bg-zinc-950/85 px-2 py-0.5 text-xs text-zinc-300", cls)}><span className="truncate">chez <bdi>{texteAmi(s.source_name)}</bdi></span></span>;

export const PosterCard = memo(function PosterCard({ r, onOpen, onSync, chez }: CardProps) {
  const { s } = r;
  return (
    <li className="group relative overflow-hidden rounded-2xl bg-zinc-900/70 transition-shadow duration-150 motion-reduce:transition-none hover:ring-1 hover:ring-[#F27D26]/70 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#F27D26]">
      <button type="button" onClick={() => onOpen(s)} aria-label={`Ouvrir ${s.title}${r.miss > 0 ? `, ${plural(r.miss, "manquant")}` : ""}`} className="block w-full text-left">
        <div className="relative aspect-[2/3] bg-zinc-800/50">
          {s.thumb ? <img src={s.thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-zinc-600"><Film className="h-8 w-8" /></div>}
          <span className="absolute left-1.5 top-1.5 flex max-w-[75%] flex-wrap items-center gap-1">
            <span title={r.st} className="flex h-4 w-4 items-center justify-center rounded-full bg-zinc-950/80"><Dot st={r.st} /></span>
            {!r.linked && <span className="rounded-full bg-zinc-950/85 px-2 py-0.5 text-xs font-semibold text-[#F27D26]">non liée</span>}
          </span>
          {!!s.favorite && <span title="Favorite" aria-label="Favorite" className={cx("absolute top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-950/85 text-[#F27D26]", r.miss > 0 ? "right-9" : "right-1.5")}><Star className="h-3.5 w-3.5" fill="currentColor" /></span>}
          {r.miss > 0 && <span title={plural(r.miss, "épisode manquant", "épisodes manquants")} className="absolute right-1.5 top-1.5 rounded-full bg-[#F27D26] px-1.5 py-0.5 text-xs font-bold tabular-nums text-zinc-950">{r.miss}</span>}
          {(s.removed_at || (chez && s.partage)) && (
            <span className="absolute bottom-1.5 left-1.5 right-1.5 flex flex-wrap items-center gap-1">
              {s.removed_at && <span className="rounded-full bg-red-900/90 px-2 py-0.5 text-xs text-red-200">disparue</span>}
              {chez && s.partage && <Chez s={s} cls="" />}
            </span>
          )}
        </div>
        <div className="px-3 py-2 tel:px-2">
          <div className="text-xs font-semibold pc:truncate tel:line-clamp-2 tel:min-h-8 tel:hyphens-auto tel:break-words" title={s.title}>{s.title}</div>
          <div className="truncate text-xs text-zinc-400">{s.year ?? "—"}</div>
        </div>
      </button>
      <div className="absolute bottom-14 right-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:hidden">
        <button type="button" aria-label={`Ouvrir la fiche de ${s.title}`} title="Ouvrir la fiche" onClick={() => onOpen(s)} className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-950/85 text-zinc-200 hover:bg-zinc-950 hover:text-[#F27D26]"><ExternalLink className="h-3.5 w-3.5" /></button>
        <button type="button" aria-label={`Mettre à jour ${s.title}`} title="Mettre à jour" onClick={() => onSync(s)} className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-950/85 text-zinc-200 hover:bg-zinc-950 hover:text-[#F27D26]"><RefreshCw className="h-3.5 w-3.5" /></button>
      </div>
    </li>
  );
});

export const ListRow = memo(function ListRow({ r, onOpen, onSync, chez }: CardProps) {
  const { s } = r;
  return (
    <li className="group flex items-center gap-1 rounded-2xl bg-zinc-900/70 transition-shadow duration-150 motion-reduce:transition-none hover:ring-1 hover:ring-[#F27D26]/70 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#F27D26]">
      <button type="button" onClick={() => onOpen(s)} aria-label={`Ouvrir ${s.title}${r.miss > 0 ? `, ${plural(r.miss, "manquant")}` : ""}`} className="flex min-w-0 flex-1 items-stretch gap-3 rounded-2xl p-2 pr-3 text-left pc:gap-4 pc:pr-4">
        <span className="flex h-[120px] w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-950 pc:h-[195px] pc:w-[130px]">{s.thumb ? <img src={s.thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Film className="h-7 w-7 text-zinc-700" />}</span>
        {/* Titre en haut, année et statut (à droite sur PC, dessous sur téléphone), résumé, puis styles. */}
        <span className="flex min-w-0 flex-1 flex-col gap-1 pc:gap-2 pc:py-1">
          <span className="flex flex-col gap-1 pc:flex-row pc:items-center pc:gap-3">
            <span className="flex min-w-0 items-start gap-2 pc:flex-1">
              <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-[#F27D26] line-clamp-2 pc:line-clamp-1 pc:text-base">{s.title}{!r.linked && <span className="ml-2 text-xs font-semibold text-zinc-300">non liée</span>}{s.removed_at && <span className="ml-2 text-xs text-red-400">disparue</span>}{chez && s.partage && <Chez s={s} cls="ml-2 align-middle bg-zinc-800" />}</span>
              {r.miss > 0 && <span title={plural(r.miss, "épisode manquant", "épisodes manquants")} className="shrink-0 rounded-full bg-[#F27D26] px-1.5 py-0.5 text-xs font-bold tabular-nums text-zinc-950 pc:hidden">{r.miss}</span>}
            </span>
            <span className="flex items-center gap-3 text-xs text-zinc-400">
              <span className="shrink-0 pc:w-10">{s.year ?? "—"}</span>
              <span className="flex shrink-0 items-center gap-1.5 pc:w-24"><Dot st={r.st} /><span className="truncate">{r.st}</span></span>
              <span className="hidden w-9 shrink-0 text-right pc:block">{r.miss > 0 && <span title={plural(r.miss, "épisode manquant", "épisodes manquants")} className="rounded-full bg-[#F27D26] px-1.5 py-0.5 text-xs font-bold tabular-nums text-zinc-950">{r.miss}</span>}</span>
            </span>
          </span>
          {s.summary && <span className="max-w-[90ch] text-xs leading-snug text-zinc-300 line-clamp-3 pc:text-[13px] pc:leading-relaxed">{plain(s.summary)}</span>}
          <span className="mt-auto hidden flex-wrap gap-1.5 overflow-hidden pc:flex pc:max-h-6">
            {s.section_title && <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[#F27D26]/10 px-2.5 text-xs text-[#F27D26]"><MapPin className="h-3 w-3" />{s.section_title}</span>}
            {(s.categories ?? []).map((c) => <span key={c} className="inline-flex h-6 items-center rounded-full bg-zinc-800 px-2.5 text-xs text-zinc-300">{c}</span>)}
          </span>
        </span>
      </button>
      <button type="button" aria-label={`Mettre à jour ${s.title}`} title="Mettre à jour" onClick={() => onSync(s)} className="mr-2 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-[#F27D26] group-hover:flex focus-visible:flex [@media(hover:none)]:hidden"><RefreshCw className="h-3.5 w-3.5" /></button>
    </li>
  );
});

/** Hauteur utile la plus petite de l'écran (barre d'adresse affichée) : elle ne change pas quand cette barre se replie. */
function petiteHauteur(): number {
  const d = document.createElement("div");
  d.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
  document.body.appendChild(d);
  const h = d.getBoundingClientRect().height; d.remove();
  return h || window.innerHeight;
}
/** Téléphone et tablette : nombre de colonnes d'affiches pour que deux rangées entières tiennent à l'écran (carte d'au moins 98 px de large). */
export function colonnesAffiches(largeur: number, hauteur: number): number {
  const W = largeur - 32, GAP = 12, TEXTE = 64, CADRE = 207, MIN = 98;
  const max = Math.max(MIN, ((hauteur - CADRE - GAP) / 2 - TEXTE) / 1.5);
  return Math.max(2, Math.min(Math.floor((W + GAP) / (MIN + GAP)), Math.ceil((W + GAP) / (max + GAP))));
}
export function useColonnesAffiches(actif: boolean): number | undefined {
  const calc = () => colonnesAffiches(window.innerWidth, petiteHauteur());
  const [n, setN] = useState(() => (actif ? calc() : 0));
  useEffect(() => {
    if (!actif) return;
    let w = window.innerWidth, t = 0;
    setN(calc());
    // Seul un changement de largeur (rotation de l'écran) recalcule : la barre d'adresse et le clavier ne changent que la hauteur.
    const h = () => { if (window.innerWidth === w) return; w = window.innerWidth; window.clearTimeout(t); t = window.setTimeout(() => setN(calc()), 120); };
    window.addEventListener("resize", h);
    return () => { window.removeEventListener("resize", h); window.clearTimeout(t); };
  }, [actif]);
  return actif ? n : undefined;
}

export { STATUS_ORDER };
