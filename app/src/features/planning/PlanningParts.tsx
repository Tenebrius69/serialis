import { ECRAN_TEL, ECRAN_PC } from "../../shared/ecran";
import { memo, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeft, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock, ExternalLink, Film, ListChecks, X } from "lucide-react";
import type { AgendaItem } from "../../shared/api";
import { Info, cx, useBackClose } from "../../shared/ui";
import { TrailerButton } from "../watch/Trailer";
import { mode } from "../../shared/mode";
import { capFirst, statusLabel, texteAmi } from "../../shared/labels";

// ---------- Dates (toujours en heure locale) ----------
/** Mention « chez X » d'une série d'ami (nom reçu d'un ami, affiché en texte seulement). N'existe que si un autre serveur est suivi. */
const ChezAmi = ({ it }: { it: AgendaItem }) => it.chez === undefined ? null : <span title={`Chez ${texteAmi(it.chez)}`} className="ml-1 font-normal text-zinc-400">chez <bdi>{texteAmi(it.chez)}</bdi></span>;

export const sod = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const p2 = (n: number) => String(n).padStart(2, "0");
export const dk = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const weekStart = (d: Date) => addDays(sod(d), -((d.getDay() + 6) % 7));
export const WD = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
const LONG = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const WDAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric" });
export const fmtLong = (d: Date) => LONG.format(d);
export function dayTitle(d: Date, today: Date) {
  const diff = Math.round((sod(d).getTime() - sod(today).getTime()) / 86400000);
  if (diff === 0) return `Aujourd'hui, ${WDAY.format(d)}`;
  if (diff === 1) return `Demain, ${WDAY.format(d)}`;
  return LONG.format(d);
}

// ---------- Modèle d'un épisode affiché ----------
export type EpState = "have" | "todo" | "prev";
export interface Ep { uid: string; it: AgendaItem; d: Date | null; k: string | null; code: string; state: EpState; known: boolean; status: string; section: string; source: string; t: number }

export const TONE: Record<EpState, { bar: string; dot: string; label: string; text: string }> = {
  have: { bar: "border-l-emerald-500", dot: "bg-emerald-500", label: "Présent dans Plex", text: "text-emerald-400" },
  todo: { bar: "border-l-[#F27D26]", dot: "bg-[#F27D26]", label: "À venir ou non présent", text: "text-[#F27D26]" },
  prev: { bar: "border-l-zinc-500", dot: "bg-zinc-500", label: "Prévisionnel", text: "text-zinc-400" },
};

export function parseWhen(e: AgendaItem): Date | null {
  const s = e.airstamp || e.airdate;
  if (!s) return null;
  if (!e.airstamp && /^\d{4}-\d{2}-\d{2}$/.test(s)) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}
export const codeOf = (e: AgendaItem) => (e.season != null && e.number != null ? `S${p2(e.season)}E${p2(e.number)}` : "");

/** Assainit le HTML TVMaze en texte brut (DOMParser n'exécute rien). */
export function plain(html?: string | null): string {
  if (!html) return "";
  try {
    const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n"), "text/html");
    return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
  } catch { return html.replace(/<[^>]*>/g, ""); }
}

/** Piège le focus dans un conteneur ; Échap ferme ; le focus revient à l'élément précédent. */
export function useTrap(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  useBackClose(onClose);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab" || !ref.current) return;
      const el = [...ref.current.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])")];
      if (!el.length) return;
      const first = el[0], last = el[el.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); prev?.focus?.(); };
  }, [ref, onClose]);
}

const SHORT = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric" });
const DAYMON = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
/** Libellé de date relatif et court : Aujourd'hui, Demain, Mer. 25, puis 25 déc. au-delà de deux semaines. */
export function relDay(d: Date, today: Date) {
  const diff = Math.round((sod(d).getTime() - sod(today).getTime()) / 86400000);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return "Demain";
  return capFirst(diff < 14 ? SHORT.format(d) : DAYMON.format(d));
}

// ---------- Légende (bouton « ? » et pastille d'aide) ----------
const LEGEND_TXT: Record<EpState, string> = { have: "Présent dans Plex", todo: "À venir ou pas encore présent", prev: "Prévisionnel (date estimée)" };
export function LegendHelp({ neutral }: { neutral: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button type="button" aria-label="Légende des couleurs" title="Légende des couleurs" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-transparent bg-zinc-900 text-zinc-300 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] tel:h-11 tel:w-11"><CircleHelp className="h-4 w-4" /></button>
      {open && (
        <div role="dialog" aria-label="Légende des couleurs" className="absolute right-0 top-full z-50 mt-1 w-64 space-y-1.5 border p-3 text-xs text-zinc-300 rounded-2xl border-transparent bg-zinc-800 tel:p-4 shadow-black/60 pc:left-0 pc:right-auto">
          {(Object.keys(TONE) as EpState[]).filter((s) => !(neutral && s === "have")).map((s) => (
            <div key={s} className="flex items-center gap-2"><span aria-hidden="true" className={cx("h-2.5 w-2.5 shrink-0 rounded-full", TONE[s].dot)} />{LEGEND_TXT[s]}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Téléphone : l'état (présent, à venir, prévisionnel) est une pastille, à la place de la barre de gauche du PC. */
export const StateDot = ({ state }: { state: EpState }) => <span aria-hidden="true" className={cx("h-2.5 w-2.5 shrink-0 rounded-full", TONE[state].dot)} />;

// ---------- Bande « Prochaines sorties » ----------
export const NextStrip = memo(function NextStrip({ items, today, open, onToggle, onEp }: { items: Ep[]; today: Date; open: boolean; onToggle: () => void; onEp: (e: Ep) => void }) {
  return (
    <section aria-label="Prochaines sorties" className="mb-3">
      <div className="flex items-center gap-2">
      <button type="button" onClick={onToggle} aria-expanded={open} className="inline-flex min-h-6 items-center gap-1.5 rounded text-xs font-bold uppercase tracking-wide hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] tel:min-h-11 tel:px-1 tel:text-sm tel:normal-case tel:tracking-normal text-zinc-100">
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}Prochaines sorties{!open && items.length > 0 && <span className="font-normal normal-case text-zinc-400">({items.length})</span>}
      </button>
      <Info sujet="Prochaines sorties">Les prochains épisodes de vos séries favorites. Pour en ajouter une, touchez « Mettre en favori » dans sa fiche.</Info>
      </div>
      {open && (items.length === 0 ? (
        <p className="text-xs text-zinc-400">Aucune sortie à venir parmi vos favoris. Ajoutez une série avec « Mettre en favori » dans sa fiche.</p>
      ) : (
        <ul className="flex gap-2 overflow-x-auto overscroll-x-contain pb-0.5 [scrollbar-width:thin]" aria-label="Prochaines sorties, défilement horizontal">
          {items.map((e) => (
            <li key={e.uid} className="shrink-0">
              <button type="button" onClick={() => onEp(e)} aria-label={`${e.it.showTitle} ${e.code}, ${e.d ? relDay(e.d, today) : ""}, ${TONE[e.state].label}`}
                className="flex h-[60px] w-48 items-center gap-2 px-1.5 py-1 text-left focus-visible:outline-none tel:h-16 tel:gap-2.5 tel:px-2.5 focus-visible:ring-2 focus-visible:ring-[#F27D26] rounded-2xl bg-zinc-900/70 hover:ring-1 hover:ring-[#F27D26]/70">
                {e.it.thumb ? <img src={e.it.thumb} alt="" loading="lazy" decoding="async" className="h-11 w-8 shrink-0 rounded-lg object-cover" /> : <div className="h-11 w-8 shrink-0 rounded-lg bg-zinc-800" />}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[#F27D26]"><span aria-hidden="true" className={cx("h-2 w-2 shrink-0 rounded-full", TONE[e.state].dot)} />{e.d ? relDay(e.d, today) : ""}</span>
                  <span className="block truncate text-xs font-semibold">{e.it.showTitle}<ChezAmi it={e.it} /></span>
                  <span className="block text-xs tabular-nums text-zinc-400">{e.code}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
});

// ---------- Bandeau « Ce soir » ----------
export type TonightKey = "watch" | "fetch" | "soon";
export const TONIGHT_TITLE: Record<TonightKey, string> = { watch: "À regarder", fetch: "À récupérer", soon: "À venir" };
/** Compteurs sur TOUTES les séries suivies (ni filtres ni période). « À regarder » est null si le serveur ne donne pas le statut « vu ». */
/** Épisodes du planning enrichis par la bibliothèque (statut, section) : partagés par le Planning et l'Audit (« À suivre »). */
export function episodesDe(data: AgendaItem[] | null, lib: { rating_key: string; status?: string | null; section_title?: string | null; source_name?: string | null }[] | null): Ep[] {
  const meta = new Map<string, { st: string; sec: string; src: string }>();
  for (const s of lib ?? []) meta.set(s.rating_key, { st: statusLabel(s.status ?? null), sec: s.section_title ?? "", src: s.source_name ?? "" });
  return (data ?? []).map((it: AgendaItem, i) => {
    const d = parseWhen(it), m = meta.get(it.ratingKey);
    return {
      uid: `${it.ratingKey}-${it.id}-${i}`, it, d, k: d ? dk(d) : null, code: codeOf(it), t: d ? d.getTime() : Infinity,
      state: it.isPrevisional ? "prev" : it.isDownloaded ? "have" : "todo", known: it.isDownloaded !== undefined,
      status: m?.st ?? "", section: m?.sec ?? "", source: m?.src ?? "",
    } as Ep;
  });
}
export function tonightOf(all: Ep[], today: Date): Record<TonightKey, Ep[]> & { seen: boolean } {
  const from = addDays(today, -6).getTime(), tomorrow = addDays(today, 1).getTime(), to = addDays(today, 8).getTime(), now = Date.now();
  const seen = all.some((e) => e.it.isWatched !== undefined);
  const out: Record<TonightKey, Ep[]> & { seen: boolean } = { watch: [], fetch: [], soon: [], seen };
  for (const e of all) {
    if (!e.d || e.state === "prev" || !e.known) continue;
    const day = sod(e.d).getTime();
    if (day >= from && day < tomorrow) {
      if (e.state === "have") { if (e.it.isWatched === false) out.watch.push(e); }
      else if (e.t > now) out.soon.push(e); // diffusé plus tard aujourd'hui : pas encore à récupérer
      else out.fetch.push(e);
    } else if (day >= tomorrow && day < to) out.soon.push(e);
  }
  for (const l of [out.watch, out.fetch, out.soon]) l.sort((a, b) => a.t - b.t || a.it.showTitle.localeCompare(b.it.showTitle, "fr"));
  return out;
}
export const TonightBar = memo(function TonightBar({ data, onOpen }: { data: ReturnType<typeof tonightOf>; onOpen: (k: TonightKey) => void }) {
  const keys: TonightKey[] = data.seen ? ["watch", "fetch", "soon"] : ["fetch", "soon"];
  const lbl: Record<TonightKey, string> = { watch: "à regarder", fetch: "à récupérer", soon: "à venir" };
  return (
    <section aria-label="Ce soir" className="mb-2 flex items-center gap-1">
      <ul className="flex min-w-0 flex-1 items-center gap-1 tel:gap-1">
        {keys.map((k) => {
          const n = data[k].length;
          const inner = <><b className={cx("tabular-nums", n ? "text-[#F27D26]" : "text-zinc-400")}>{n}</b> {lbl[k]}</>;
          return (
            <li key={k} className="min-w-0 tel:flex-1">
              {n > 0 ? (
                <button type="button" onClick={() => onOpen(k)} aria-label={`${n} ${lbl[k]} : voir la liste`}
                  className="inline-flex min-h-8 w-full items-center justify-center gap-1 whitespace-nowrap border px-2.5 text-xs font-semibold text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] tel:min-h-11 rounded-full border-transparent bg-zinc-900 tel:px-1">{inner}</button>
              ) : (
                <span aria-label={`${n} ${lbl[k]}`} className="inline-flex min-h-8 w-full items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs text-zinc-400 tel:min-h-11 tel:px-1">{inner}</span>
              )}
            </li>
          );
        })}
      </ul>
      <Info sujet="Ce soir">
        <p><b className="text-zinc-100">À regarder</b> : diffusés ces 7 derniers jours (aujourd'hui compris), présents dans Plex et pas encore vus. <b className="text-zinc-100">À récupérer</b> : même période, déjà diffusés et pas encore dans Plex. <b className="text-zinc-100">À venir</b> : plus tard aujourd'hui et jusqu'à dans 7 jours.</p>
        <p className="mt-1.5">Les compteurs portent sur toutes vos séries suivies : ni les filtres ni la période affichée ne les changent. Les épisodes sans date, prévisionnels ou dont la présence dans Plex est inconnue ne sont pas comptés.</p>
        <p className="mt-1.5">Le statut « vu » date de la dernière lecture de Plex : un épisode regardé depuis peut encore apparaître dans « à regarder ».{!data.seen && " Ici, le serveur ne le fournit pas encore : « à regarder » est masqué."}</p>
      </Info>
    </section>
  );
});

// ---------- Semaine ----------
export const WeekView = memo(function WeekView({ start, byDay, today, onEp, onDay }: { start: Date; byDay: Map<string, Ep[]>; today: Date; onEp: (e: Ep) => void; onDay: (k: string, d: Date) => void }) {
  const todayRef = useRef<HTMLElement>(null);
  const tk = dk(today);
  // Sur téléphone, amène « aujourd'hui » à l'écran. Seule la page est défilée, avec des positions de mise en page :
  // scrollIntoView, pendant la rotation du cube, déplaçait aussi la zone qui porte le cube.
  useEffect(() => {
    const el = todayRef.current;
    const page = el?.closest<HTMLElement>("main > div");
    if (!el || !page || !matchMedia(ECRAN_TEL).matches) return;
    let haut = 0;
    for (let n: HTMLElement | null = el; n && n !== page; n = n.offsetParent as HTMLElement | null) haut += n.offsetTop;
    const bas = haut + el.offsetHeight, avant = page.scrollTop;
    if (bas > page.scrollTop + page.clientHeight) page.scrollTop = Math.round(Math.min(haut, bas - page.clientHeight));
    else if (haut < page.scrollTop) page.scrollTop = Math.round(haut);
    if (page.scrollTop !== avant) page.dataset.auto = "";
  }, [start]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  // PC : nombre d'épisodes qui tiennent dans une colonne, d'après sa hauteur réelle (6 au départ, puis ajusté). Téléphone : 6, liste verticale.
  const grille = useRef<HTMLDivElement>(null);
  const [cap, setCap] = useState(6);
  useEffect(() => {
    const el = grille.current;
    if (!el) return;
    const mq = matchMedia(ECRAN_PC);
    const calc = () => {
      const col = el.firstElementChild as HTMLElement | null, h3 = col?.querySelector("h3");
      if (!mq.matches || !col || !h3) { setCap(6); return; }
      const li = col.querySelector("li"), ligne = li ? li.offsetHeight : 32;
      const dispo = col.clientHeight - 16 - h3.offsetHeight - 6;
      setCap(Math.max(1, Math.floor((dispo - (ligne + 4)) / (ligne + 4))));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    mq.addEventListener("change", calc);
    return () => { ro.disconnect(); mq.removeEventListener("change", calc); };
  }, []);
  return (
    <div ref={grille} className="grid grid-cols-1 gap-2 pc:h-full pc:grid-cols-7 pc:grid-rows-1">
      {days.map((d, i) => {
        const k = dk(d), eps = byDay.get(k) ?? [], isToday = k === tk, pleine = Math.max(cap, 1) + 1, MAX = eps.length <= pleine ? eps.length : cap;
        return (
          <section key={k} ref={isToday ? todayRef : undefined} data-aujourdhui={isToday ? "" : undefined} aria-label={fmtLong(d)} className={cx("scroll-mt-28 border p-2 rounded-3xl border-transparent tel:p-3 pc:min-h-0 pc:overflow-y-auto", isToday ? "bg-[#F27D26]/10" : "bg-zinc-900/70")}>
            <h3 className={cx("mb-1.5 flex flex-wrap items-baseline gap-x-1.5 text-xs font-bold uppercase tracking-wide tel:px-1.5", isToday ? "text-[#F27D26]" : "text-zinc-400")}>
              {WD[i]}<span className="text-sm">{d.getDate()}</span>{isToday && <span className="font-normal normal-case">aujourd'hui</span>}
            </h3>
            <ul className="space-y-1 tel:space-y-0">
              {eps.slice(0, MAX).map((e) => (
                <li key={e.uid}>
                  <button type="button" onClick={() => onEp(e)} title={`${e.it.showTitle} ${e.code}`}
                    className={cx("flex min-h-8 w-full flex-col px-1.5 py-1 text-left tel:min-h-11 tel:flex-row tel:items-center tel:gap-2.5 rounded-xl bg-transparent tel:py-2 hover:bg-zinc-800/60", TONE[e.state].bar, e.state === "prev" && "opacity-85")}>
                    <span className="flex min-w-0 items-center gap-1.5 tel:contents"><StateDot state={e.state} /><span className="truncate text-xs font-semibold tel:min-w-0 tel:flex-1">{e.it.showTitle}<ChezAmi it={e.it} /></span></span>
                    <span className="text-xs text-zinc-400 tel:shrink-0 tel:tabular-nums">{e.code}</span>
                  </button>
                </li>
              ))}
            </ul>
            {eps.length > MAX && (
              <button type="button" onClick={() => onDay(k, d)} className="mt-1 min-h-8 w-full text-xs font-semibold text-[#F27D26] tel:min-h-11 rounded-full hover:bg-zinc-800/60">+{eps.length - MAX} de plus</button>
            )}
            {!eps.length && <p className="px-1.5 py-1 text-xs text-zinc-400 pc:hidden">Rien ce jour-là</p>}
          </section>
        );
      })}
    </div>
  );
});

// ---------- Mois ----------
const DAYMONTH = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const dayName = (d: Date, n: number) => `${DAYMONTH.format(d)} : ${n === 0 ? "aucun épisode" : `${n} épisode${n > 1 ? "s" : ""}`}`;
/** Hauteur d'une ligne d'épisode (text-xs, leading-4) et place prise par le numéro du jour et les marges d'une case. */
const LINE_H = 16, CELL_HEAD = 30;
/** Téléphone, vue Agenda : calendrier du mois (lundi en premier), nombre de sorties par jour, et liste du jour choisi sous la grille. */
export const AgendaMois = memo(function AgendaMois({ month, byDay, today, sel, onSel, onEp }: { month: Date; byDay: Map<string, Ep[]>; today: Date; sel: string; onSel: (k: string) => void; onEp: (e: Ep) => void }) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = weekStart(first);
  const weeks = Math.ceil((((first.getDay() + 6) % 7) + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7);
  const tk = dk(today);
  const jours = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const selDate = jours.find((d) => dk(d) === sel) ?? first;
  const liste = [...(byDay.get(sel) ?? [])].sort((a, b) => a.t - b.t);
  const nomJour = selDate.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  // Toucher un jour amène sa liste à l'écran (pas au premier affichage).
  const liste_ = useRef<HTMLElement>(null), grille = useRef<HTMLDivElement>(null), premier = useRef(true);
  const amener = (el: HTMLElement | null) => {
    const page = el?.closest<HTMLElement>("main > div");
    if (!el || !page) return;
    let haut = 0;
    for (let n: HTMLElement | null = el; n && n !== page; n = n.offsetParent as HTMLElement | null) haut += n.offsetTop;
    const bandeau = page.querySelector<HTMLElement>(".psp-bandeau")?.offsetHeight ?? 0;
    page.dataset.auto = "";
    page.scrollTo({ top: Math.max(0, haut - bandeau - 8), behavior: "auto" });
  };
  useEffect(() => {
    if (premier.current) { premier.current = false; return; }
    amener(liste_.current);
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  // Retour au calendrier : le focus revient sur le jour choisi.
  const retour = () => { amener(grille.current); grille.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true }); };
  return (
    <div className="space-y-4">
      <div ref={grille} role="grid" aria-label="Calendrier du mois" className="rounded-3xl bg-zinc-900/70 p-1.5">
        <div role="row" className="grid grid-cols-7">
          {WD.map((w) => <div key={w} role="columnheader" className="py-1.5 text-center text-xs font-semibold capitalize text-zinc-400">{w.replace(".", "")}</div>)}
        </div>
        {Array.from({ length: weeks }, (_, r) => (
          <div key={r} role="row" className="grid grid-cols-7 gap-0.5">
            {jours.slice(r * 7, r * 7 + 7).map((d) => {
              const k = dk(d), n = byDay.get(k)?.length ?? 0, autre = d.getMonth() !== month.getMonth(), actif = k === sel, auj = k === tk;
              return (
                <div key={k} role="gridcell" className="p-0.5">
                  <button type="button" onClick={() => onSel(k)} aria-pressed={actif} aria-label={`${d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}${auj ? ", aujourd'hui" : ""} : ${n ? `${n} sortie${n > 1 ? "s" : ""}` : "aucune sortie"}`}
                    className={cx("flex h-14 w-full flex-col items-center justify-between rounded-xl py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", actif ? "bg-[#F27D26]/20 ring-2 ring-[#F27D26]" : "bg-zinc-950/60", autre && "opacity-40")}>
                    <span className={cx("text-sm tabular-nums", auj ? "font-bold text-[#F27D26]" : "text-zinc-200")}>{d.getDate()}</span>
                    {n > 0 ? <span className="min-w-6 rounded-full bg-[#F27D26] px-1.5 text-center text-xs font-bold leading-5 tabular-nums text-zinc-950">{n}</span> : <span className="h-5" aria-hidden="true" />}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <section ref={liste_} aria-label={`Sorties du ${nomJour}`} aria-live="polite">
        <div className="mb-2 flex items-center gap-2 rounded-2xl bg-zinc-900 py-1 pl-3 pr-1">
          <h2 className="min-w-0 flex-1 text-base font-bold text-[#F27D26] first-letter:uppercase">{sel === tk ? `Aujourd'hui, ${nomJour}` : nomJour}</h2>
          <button type="button" onClick={retour} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-zinc-200 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]"><CalendarDays className="h-4 w-4" aria-hidden="true" />Calendrier</button>
        </div>
        {liste.length ? (
          <ul className="space-y-1.5">
            {liste.map((e) => (
              <li key={e.uid}>
                <button type="button" onClick={() => onEp(e)} className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl bg-zinc-900/70 p-2.5 text-left hover:ring-1 hover:ring-[#F27D26]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F27D26]">
                  {e.it.thumb ? <img src={e.it.thumb} alt="" loading="lazy" decoding="async" className="h-14 w-10 rounded-lg object-cover" /> : <div className="h-14 w-10 rounded-lg bg-zinc-800" />}
                  <StateDot state={e.state} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{e.it.showTitle}<ChezAmi it={e.it} /></span>
                    <span className="block truncate text-xs text-zinc-400">{e.code} {e.it.episodeTitle}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="rounded-2xl bg-zinc-900/70 px-4 py-3 text-xs text-zinc-400">Aucune sortie ce jour-là.</p>}
      </section>
    </div>
  );
});

export const MonthView = memo(function MonthView({ month, byDay, today, onDay }: { month: Date; byDay: Map<string, Ep[]>; today: Date; onDay: (k: string, d: Date) => void }) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = weekStart(first);
  // Seules les semaines qui touchent le mois sont affichées (4 à 6 lignes).
  const weeks = Math.ceil((((first.getDay() + 6) % 7) + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7);
  const tk = dk(today);
  const body = useRef<HTMLDivElement>(null);
  // Nombre de lignes d'épisodes qui tiennent dans une case (PC seulement) ; 0 = repli sur les pastilles (téléphone, case trop basse).
  const [rows, setRows] = useState(0);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const mq = matchMedia(ECRAN_PC);
    const calc = () => setRows(mq.matches ? Math.max(0, Math.floor((el.clientHeight / weeks - CELL_HEAD) / LINE_H)) : 0);
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    mq.addEventListener("change", calc);
    return () => { ro.disconnect(); mq.removeEventListener("change", calc); };
  }, [weeks]);
  return (
    <div role="grid" aria-label="Calendrier du mois" className="overflow-hidden rounded-3xl bg-zinc-900/70 p-1.5 pc:flex pc:h-full pc:flex-col">
      <div role="row" className="grid shrink-0 grid-cols-7 border-b border-transparent bg-transparent">
        {WD.map((w) => <div key={w} role="columnheader" className="py-1 text-center text-xs font-bold uppercase tracking-wide text-zinc-400">{w}</div>)}
      </div>
      <div ref={body} className="pc:grid pc:min-h-0 pc:flex-1 pc:[grid-template-rows:repeat(var(--w),minmax(0,1fr))]" style={{ "--w": weeks } as React.CSSProperties}>
      {Array.from({ length: weeks }, (_, r) => (
        <div key={r} role="row" className="grid grid-cols-7">
          {Array.from({ length: 7 }, (_, c) => {
            const d = addDays(start, r * 7 + c), k = dk(d), eps = byDay.get(k) ?? [], other = d.getMonth() !== month.getMonth(), isToday = k === tk;
            const lined = rows > 0 && eps.length > 0;
            const room = eps.length > rows ? rows - 1 : rows;
            const tip = eps.length ? `${dayName(d, eps.length)}\n${eps.slice(0, 12).map((e) => `${e.it.showTitle}${e.code ? ` · ${e.code}` : ""}`).join("\n")}${eps.length > 12 ? `\n+${eps.length - 12}` : ""}` : undefined;
            return (
              <div key={k} role="gridcell" className="min-h-0 overflow-hidden p-0.5">
                <button type="button" onClick={() => eps.length && onDay(k, d)} disabled={!eps.length} title={tip}
                  aria-label={dayName(d, eps.length)}
                  className={cx("flex h-full min-h-[56px] w-full flex-col items-start gap-0.5 p-1 text-left rounded-xl tel:p-1.5 enabled:bg-zinc-950/60 enabled:hover:bg-zinc-800 pc:min-h-0 pc:p-1.5", other && "opacity-75", isToday && "ring-1 ring-inset ring-[#F27D26] !bg-[#F27D26]/15")}>
                  <span className={cx("text-xs font-semibold leading-4", isToday ? "text-[#F27D26]" : "text-zinc-400")}>{d.getDate()}</span>
                  {lined ? (
                    <span className="flex w-full min-w-0 flex-col" aria-hidden="true">
                      {eps.slice(0, room).map((e) => (
                        <span key={e.uid} className="flex h-4 w-full min-w-0 items-center gap-1 text-xs leading-4 text-zinc-300">
                          <span className={cx("h-2 w-2 shrink-0 rounded-full", TONE[e.state].dot)} />
                          <span className="min-w-0 truncate">{e.it.showTitle}<ChezAmi it={e.it} /></span>
                          {e.code && <span className="shrink-0 tabular-nums text-zinc-400">· {e.code}</span>}
                        </span>
                      ))}
                      {eps.length > room && <span className="h-4 text-xs font-bold leading-4 tabular-nums text-[#F27D26]">+{eps.length - room}</span>}
                    </span>
                  ) : eps.length > 0 && (
                    <span className="flex flex-wrap items-center gap-0.5" aria-hidden="true">
                      {eps.slice(0, 4).map((e) => <span key={e.uid} className={cx("h-2 w-2 rounded-full", TONE[e.state].dot)} />)}
                      {eps.length > 4 && <span className="ml-0.5 text-xs font-bold tabular-nums text-zinc-300">+{eps.length - 4}</span>}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ))}
      </div>
    </div>
  );
});

// ---------- Affiches ----------
/** Rangée d'affiches d'un jour : grille sur PC, carrousel à défilement tactile (accroche) sous 900 px. */
function PosterRow({ n, children }: { n: number; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const [st, setSt] = useState({ more: false, scroll: false });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const mesure = () => {
      const scroll = el.scrollWidth > el.clientWidth + 2 && el.scrollWidth > 0 && getComputedStyle(el).overflowX === "auto";
      const more = scroll && el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setSt((o) => (o.more === more && o.scroll === scroll ? o : { more, scroll }));
    };
    mesure();
    el.addEventListener("scroll", mesure, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(mesure) : null;
    ro?.observe(el);
    return () => { el.removeEventListener("scroll", mesure); ro?.disconnect(); };
  }, [n]);
  const fleche = (e: ReactKeyboardEvent<HTMLUListElement>) => {
    if (!st.scroll || (e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.shiftKey || e.target !== e.currentTarget) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget; const pas = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 140;
    el.scrollBy({ left: (e.key === "ArrowRight" ? 1 : -1) * (pas + 12), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <ul ref={ref} role="list" tabIndex={st.scroll ? 0 : undefined} data-defile-fleches={st.scroll ? "" : undefined} data-more={st.more ? "" : undefined}
      aria-label={st.scroll ? "Sorties du jour, défilement horizontal (flèches gauche et droite)" : undefined} onKeyDown={fleche}
      className="psp-defile psp-fondu grid grid-cols-3 gap-2 min-[560px]:grid-cols-4 pc:grid-cols-6 min-[1200px]:grid-cols-8 tel:-mx-4 tel:flex tel:snap-x tel:snap-mandatory tel:gap-3 tel:overflow-x-auto tel:overscroll-x-contain tel:px-4 tel:pb-1 tel:scroll-px-4 tel:touch-pan-x tel:touch-pan-y sm:tel:-mx-6 sm:tel:px-6 sm:tel:scroll-px-6">
      {children}
    </ul>
  );
}
/** Regroupe les épisodes d'une même série sortis le même jour (ordre conservé). */
function groupeSeries(eps: Ep[]): Ep[][] {
  const m = new Map<string, Ep[]>();
  for (const e of eps) { const k = e.it.ratingKey || e.it.showTitle; const g = m.get(k); if (g) g.push(e); else m.set(k, [e]); }
  return [...m.values()];
}
/** État d'un groupe : à venir dès qu'un épisode n'est pas là, présent seulement si tous le sont. */
const etatGroupe = (g: Ep[]): EpState => g.some((e) => e.state === "todo") ? "todo" : g.some((e) => e.state === "prev") ? "prev" : "have";
export const PostersView = memo(function PostersView({ days, today, onEp }: { days: [string, Date, Ep[]][]; today: Date; onEp: (e: Ep) => void }) {
  return (
    <div className="space-y-6">
      {days.map(([k, d, eps], di) => { const groupes = groupeSeries(eps); return (
        <section key={k} aria-label={fmtLong(d)} data-aujourdhui={di === days.findIndex(([x]) => x >= dk(today)) ? "" : undefined}>
          <h3 className={cx("mb-2 flex items-baseline gap-2 text-xs font-bold tracking-wide first-letter:uppercase tel:px-1 tel:text-sm tel:tracking-normal", k === dk(today) ? "" : "text-zinc-100")}>
            {dayTitle(d, today)}
            {groupes.length > 1 && <span className="text-xs font-normal normal-case text-zinc-400 pc:hidden">{groupes.length} séries{eps.length > groupes.length && ` · ${eps.length} épisodes`}</span>}
          </h3>
          <PosterRow n={groupes.length}>
            {groupes.map((g) => { const e = g[0], n = g.length, codes = g.map((x) => x.code).filter(Boolean).join(", "); return (
              <li key={e.uid} className="tel:w-[max(104px,min((100vw-5.5rem)/2,22svh))] tel:shrink-0 tel:snap-start">
                <button type="button" onClick={() => onEp(e)} aria-label={n > 1 ? `${e.it.showTitle}, ${n} épisodes${codes ? ` : ${codes}` : ""}` : `${e.it.showTitle} ${e.code}`} title={n > 1 ? codes || undefined : undefined}
                  className="group relative block h-full w-full overflow-hidden text-left rounded-2xl bg-zinc-900/70 hover:ring-1 hover:ring-[#F27D26]/70 focus-visible:ring-2 focus-visible:ring-[#F27D26] focus-visible:outline-none">
                  <div className="relative aspect-[2/3] bg-zinc-800/50">
                    {e.it.thumb ? <img src={e.it.thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-zinc-700"><Film className="h-6 w-6" /></div>}
                    <span className={cx("absolute bottom-1 left-1 flex items-center gap-1 rounded-full bg-zinc-950/90 px-1.5 py-0.5 text-xs font-bold tabular-nums tel:bottom-1.5 tel:left-1.5")}><StateDot state={etatGroupe(g)} />{n > 1 ? `${n} épisodes` : e.code || "—"}</span>
                  </div>
                  <div className="px-1.5 py-1 text-xs font-semibold pc:truncate tel:line-clamp-2 tel:min-h-11 tel:hyphens-auto tel:break-words tel:px-2 tel:py-1.5">{e.it.showTitle}<ChezAmi it={e.it} /></div>
                </button>
              </li>
            ); })}
          </PosterRow>
        </section>
      ); })}
    </div>
  );
});

// ---------- Frise ----------
export interface Line { key: string; title: string; next: number | null; eps: Ep[] }
const PPD: Record<number, number> = { 1: 28, 3: 10, 6: 5.5 };
export const TimelineView = memo(function TimelineView({ lines, start, zoom, today, onEp }: { lines: Line[]; start: Date; zoom: number; today: Date; onEp: (e: Ep) => void }) {
  const ppd = PPD[zoom] ?? 10, days = Math.round(zoom * 30.5), width = Math.round(days * ppd);
  const x = (d: Date) => ((sod(d).getTime() - start.getTime()) / 86400000) * ppd;
  const ticks: { d: Date; label: string }[] = [];
  for (let m = new Date(start.getFullYear(), start.getMonth() + 1, 1); x(m) < width; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) ticks.push({ d: m, label: m.toLocaleDateString("fr-FR", { month: "short", year: m.getMonth() === 0 ? "numeric" : undefined }) });
  const tx = x(today);
  return (
    <div data-frise data-tx={Math.round(tx)} className="overflow-x-auto border rounded-2xl border-transparent bg-zinc-900 overscroll-x-contain" tabIndex={0} aria-label="Frise des sorties, défilement horizontal">
      <div style={{ width: width + 160 }} className="relative min-w-full">
        <div className="sticky top-0 flex h-7 border-b bg-zinc-900/80 border-transparent text-xs text-zinc-400">
          <div className="sticky left-0 z-10 w-[120px] shrink-0 bg-zinc-900 px-2 py-1.5 tel:pl-3 pc:w-40">Série</div>
          <div className="relative flex-1">
            <span className="absolute left-1 top-1.5 capitalize">{start.toLocaleDateString("fr-FR", { month: "short" })}</span>
            {ticks.map((t) => <span key={+t.d} className="absolute top-1.5 border-l border-zinc-700 pl-1 capitalize" style={{ left: x(t.d) }}>{t.label}</span>)}
          </div>
        </div>
        <ul>
          {lines.map((l) => (
            <li key={l.key} className="flex h-11 items-stretch border-b border-zinc-800/70">
              <div className="sticky left-0 z-10 flex w-[120px] shrink-0 items-center px-2 bg-zinc-900 tel:pl-3 pc:w-40"><span className="truncate text-xs font-semibold" title={l.title}>{l.title}</span></div>
              <div className="relative flex-1">
                {ticks.map((t) => <span key={+t.d} aria-hidden="true" className="absolute inset-y-0 border-l border-zinc-800/60" style={{ left: x(t.d) }} />)}
                {l.eps.map((e) => e.d && (
                  <button key={e.uid} type="button" onClick={() => onEp(e)} aria-label={`${l.title} ${e.code}, ${fmtLong(e.d)}`} title={`${e.code} · ${fmtLong(e.d)}`}
                    className="group absolute top-1/2 -translate-x-1/2 -translate-y-1/2 p-2.5 focus-visible:outline-none" style={{ left: x(e.d) }}>
                    <span className={cx("block h-4 w-2.5 rounded-full group-hover:scale-125 group-focus-visible:ring-2 group-focus-visible:ring-white", TONE[e.state].dot)} />
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <span aria-hidden="true" className="pointer-events-none absolute bottom-0 top-0 z-[5] w-px bg-[#F27D26]" style={{ left: (typeof window !== "undefined" && matchMedia(ECRAN_PC).matches ? 160 : 120) + tx }} />
      </div>
    </div>
  );
});

// ---------- Volet de détail ----------
export function DetailPane({ ep, dayList, dayLabel, today, onClose, onPick, onBack, onLibrary, onAudit, showId }: {
  showId?: number; ep: Ep | null; dayList: Ep[] | null; dayLabel: string; today?: Date; onClose: () => void; onPick: (e: Ep) => void; onBack: (() => void) | null; onLibrary: (e: Ep) => void; onAudit?: (e: Ep) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useTrap(ref, onClose);
  const sum = ep ? plain(ep.it.summary) : "";
  const hasHour = !!ep?.d && !!ep.it.airstamp && !(ep.it.airstamp.endsWith("T12:00:00Z") && ep.it.airdate && ep.it.airstamp.startsWith(ep.it.airdate));
  const head = (t: ReactNode) => <h2 className="min-w-0 flex-1 truncate font-bold text-[#F27D26]">{t}</h2>;
  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/50" onMouseDown={onClose} aria-hidden="true" />
      <aside ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={ep ? `Détail : ${ep.it.showTitle} ${ep.code}` : today ? dayLabel : `Épisodes du ${dayLabel}`}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85dvh] flex-col border shadow-2xl rounded-t-3xl border-transparent bg-zinc-900 tel:pb-[env(safe-area-inset-bottom,0px)] pc:inset-auto pc:left-1/2 pc:top-1/2 pc:max-h-[85dvh] pc:w-[min(520px,calc(100vw-2rem))] pc:-translate-x-1/2 pc:-translate-y-1/2 pc:rounded-3xl">
        <div className="flex items-center gap-1 border-b p-2 tel:gap-2 border-transparent tel:p-3 tel:pb-1">
          {onBack && <button type="button" aria-label="Retour à la liste du jour" onClick={onBack} className="flex h-10 w-10 items-center justify-center hover:text-[#F27D26] tel:h-11 tel:w-11 tel:shrink-0 rounded-full bg-zinc-800/80 text-zinc-300"><ArrowLeft className="h-4 w-4" /></button>}
          {head(ep ? <>{ep.it.showTitle}<ChezAmi it={ep.it} /></> : today ? dayLabel : capFirst(dayLabel))}
          <button type="button" aria-label="Fermer le volet" onClick={onClose} className="flex h-10 w-10 items-center justify-center hover:text-[#F27D26] tel:h-11 tel:w-11 tel:shrink-0 rounded-full bg-zinc-800/80 text-zinc-300"><X className="h-4 w-4" /></button>
        </div>
        <div className="overflow-y-auto overscroll-contain p-4">
          {ep ? (
            <div className="space-y-3">
              <div className="flex gap-3">
                <div className="h-36 w-24 shrink-0 overflow-hidden rounded-xl bg-zinc-950/60">
                  {ep.it.thumb ? <img src={ep.it.thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Film className="m-8 h-8 w-8 text-zinc-700" />}
                </div>
                <div className="min-w-0 space-y-1.5">
                  <div className="text-xs font-bold tabular-nums text-[#F27D26]">{ep.code || "Épisode"}</div>
                  <div className="text-sm font-semibold">{ep.it.episodeTitle || "Titre à venir"}</div>
                  <div className="text-xs text-zinc-400 first-letter:uppercase">
                    {ep.d ? `${fmtLong(ep.d)}${hasHour ? ` · ${ep.d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : ""}` : "Date à confirmer"}
                  </div>
                  <div className={cx("inline-flex items-center gap-1.5 text-xs", TONE[ep.state].text)}>
                    {ep.state === "have" ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                    {ep.state === "prev" ? "Prévisionnel" : !ep.known ? "Présence dans Plex inconnue" : ep.state === "have" ? `Présent dans Plex${ep.it.quality ? ` (${/^\d+$/.test(ep.it.quality) ? `${ep.it.quality}p` : ep.it.quality})` : ""}` : "Pas encore dans Plex"}
                  </div>
                </div>
              </div>
              {(ep.status || ep.section) && <div className="text-xs text-zinc-400">{[ep.status, ep.section].filter(Boolean).join(" · ")}</div>}
              <p className="whitespace-pre-line text-[13px] leading-relaxed text-zinc-300">{sum || "Pas de résumé disponible."}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => onLibrary(ep)} className="inline-flex min-h-10 items-center gap-1.5 border px-3 text-xs tel:min-h-11 rounded-full border-transparent bg-zinc-800/80 tel:px-4 hover:text-[#F27D26]"><ExternalLink className="h-3.5 w-3.5" />Voir la série dans la Bibliothèque</button>
                {onAudit && <button type="button" onClick={() => onAudit(ep)} className="inline-flex min-h-10 items-center gap-1.5 border px-3 text-xs tel:min-h-11 rounded-full border-transparent bg-zinc-800/80 tel:px-4 hover:text-[#F27D26]"><ListChecks className="h-3.5 w-3.5" />Audit de cette série</button>}
                {showId && !mode.autonome && ep.state !== "have" && <TrailerButton showId={showId} title={ep.it.showTitle} season={ep.it.season} />}
              </div>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {(dayList ?? []).map((e) => (
                <li key={e.uid}>
                  <button type="button" onClick={() => onPick(e)} className={cx("flex min-h-10 w-full items-center gap-2 px-2 py-1.5 text-left tel:min-h-12 tel:gap-2.5 rounded-2xl bg-zinc-950/60 tel:px-3.5", TONE[e.state].bar)}><StateDot state={e.state} />
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold">{e.it.showTitle}<ChezAmi it={e.it} /></span>
                    {today && e.d && <span className="text-xs text-zinc-400">{relDay(e.d, today)}</span>}
                    <span className="text-xs tabular-nums text-zinc-400">{e.code}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}
