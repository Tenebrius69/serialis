import { ECRAN_TEL } from "../../../shared/ecran";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChevronDown, Check, RefreshCw, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X, Clock, FilterX, CalendarSync, CalendarCheck, List, CalendarRange, Calendar, LayoutGrid, ChartGantt, type LucideIcon } from "lucide-react";
import { api, type AgendaItem, type Show } from "../../../shared/api";
import { SeriesHost } from "../../series/SeriesHost";
import { Button, Empty, ErrorBox, FILTERS_EVENT, PERIOD_EVENT, usePublishBadge, useTabAction, Loading, Modal, MoreMenu, ProgressBar, cx, goPage, errText, loadLS, saveLS, useAsync, useDialog, useProgress } from "../../../shared/ui";
import { DrawerFoot, FacetRow, FoldGroups, Group } from "../../library/LibraryParts";
import { useMedia } from "../../../shared/hooks";
import { PAGE_NAMES, plural, statusLabel, STATUS_ORDER, texteAmi } from "../../../shared/labels";
import { mode } from "../../../shared/mode";
import {
  AgendaMois, episodesDe, DetailPane, LegendHelp, StateDot, MonthView, NextStrip, PostersView, TimelineView, TonightBar, TONIGHT_TITLE, WeekView, WD, addDays, codeOf, dayTitle, dk, fmtLong, parseWhen, sod, tonightOf, useTrap, weekStart,
  type Ep, type Line, type TonightKey,
} from "../PlanningParts";

type View = "list" | "week" | "month" | "posters" | "timeline";
type Range = "today" | "soon" | "week" | "month";
/** Vues adaptées à un téléphone tenu en portrait. */
const PORTRAIT: View[] = ["list", "week", "posters"];
const VIEWS: [View, string, LucideIcon][] = [["list", "Liste", List], ["week", "Semaine", CalendarRange], ["month", "Mois", Calendar], ["posters", "Affiches", LayoutGrid], ["timeline", "Frise", ChartGantt]];
const RANGES: [Range, string][] = [["today", "Aujourd'hui"], ["soon", "Prochainement"], ["week", "Cette semaine"], ["month", "Mois"]];
const KEY = "psp.planning.prefs";
const STRIP_KEY = "psp.planning.strip";
type FK = "status" | "section" | "source" | "presence" | "kind";
interface Prefs { view: View; range: Range; zoom: 1 | 3 | 6; allSeries: boolean; status: string[]; section: string[]; source: string[]; presence: string[]; kind: string[]; ongoing: boolean; hidePrev: boolean; panel: boolean }
const DEF: Prefs = { view: "week", range: "week", zoom: 3, allSeries: false, status: [], section: [], source: [], presence: [], kind: [], ongoing: false, hidePrev: false, panel: false };
const FKS: FK[] = ["status", "section", "source", "presence", "kind"];
const PRES: [string, string][] = [["have", "Présent dans Plex"], ["todo", "Pas encore présent"], ["unknown", "Inconnu"]];
const KINDS: [string, string][] = [["dated", "Épisodes datés"], ["prev", "Prévisionnels"]];
const presOf = (e: Ep) => (!e.known ? "unknown" : e.state === "have" ? "have" : "todo");
const kindOf = (e: Ep) => (e.state === "prev" ? "prev" : "dated");
const VAL: Record<FK, (e: Ep) => string> = { status: (e) => e.status, section: (e) => e.section, source: (e) => e.source, presence: presOf, kind: kindOf };
const LBL: Record<string, string> = Object.fromEntries([...PRES, ...KINDS]);
function readPrefs(): Prefs {
  const r = loadLS<Partial<Prefs>>(KEY, {});
  const o = r && typeof r === "object" ? r : {};
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    view: (["list", "week", "month", "posters", "timeline"] as View[]).includes(o.view as View) ? (o.view as View) : DEF.view,
    range: (["today", "soon", "week", "month"] as Range[]).includes(o.range as Range) ? (o.range as Range) : DEF.range,
    zoom: o.zoom === 1 || o.zoom === 3 || o.zoom === 6 ? o.zoom : DEF.zoom,
    allSeries: o.allSeries === true, ongoing: o.ongoing === true, hidePrev: o.hidePrev === true,
    status: arr(o.status), section: arr(o.section), source: arr(o.source), presence: arr(o.presence), kind: arr(o.kind), panel: typeof o.panel === "boolean" ? o.panel : DEF.panel,
  };
}
const monthLabel = (d: Date) => d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
const MD = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const MDS = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
/** Libellé court de la semaine (lundi au dimanche) : « 23 – 29 novembre », « 30 nov. – 6 déc. », année ajoutée si elle diffère de l'actuelle. */
function weekLabel(w: Date, now: Date) {
  const e = addDays(w, 6), same = w.getMonth() === e.getMonth(), yr = w.getFullYear() !== now.getFullYear() || e.getFullYear() !== now.getFullYear() ? ` ${e.getFullYear()}` : "";
  return same ? `${w.getDate()} – ${MD.format(e)}${yr}` : `${MDS.format(w)} – ${MDS.format(e)}${yr}`;
}

/** Dernier texte du compteur : réserve sa place exacte pendant le chargement suivant. */
let dernierCompteur = "48 épisodes";
/** Très petit écran (< 360 px) : « 48 épisodes » se réduit à « 48 » (mot lu par les lecteurs d'écran), pour laisser la place à la période. */
const court = (t: string) => { const i = t.includes("·") ? -1 : t.indexOf(" "); return i < 0 ? t : <>{t.slice(0, i)}<span className="max-[359px]:sr-only">{t.slice(i)}</span></>; };

const COLLATEUR_FR = new Intl.Collator("fr");
/** Texte de recherche d'un épisode, minuscule, calculé une seule fois (la frappe ne reconstruit plus des milliers de chaînes). */
const MEULES = new WeakMap<object, string>();
const meule = (e: Ep) => { let m = MEULES.get(e); if (m === undefined) { m = `${e.it.showTitle} ${e.it.episodeTitle ?? ""}`.toLowerCase(); MEULES.set(e, m); } return m; };

export default function Planning() {
  const { data, error, loading, reload } = useAsync(api.agenda);
  const lib = useAsync(api.library);
  const { notify } = useDialog();
  const [p, setP] = useState<Prefs>(readPrefs);
  // Téléphone (portrait et paysage) : trois vues seulement, Liste, Agenda (semaine) et Affiches ; Mois et Frise restent sur PC (choix mémorisé gardé).
  const portrait = useMedia(ECRAN_TEL);
  const vue: View = portrait && !PORTRAIT.includes(p.view) ? (p.view === "month" ? "week" : "list") : p.view;
  // Téléphone : l'Agenda est un calendrier du mois ; le jour choisi (aujourd'hui d'office) s'affiche sous la grille.
  const agendaMois = portrait && vue === "week";
  const [jourSel, setJourSel] = useState(() => dk(sod(new Date())));
  const set = useCallback((patch: Partial<Prefs>) => setP((x) => { const n = { ...x, ...patch }; saveLS(KEY, n); return n; }), []);
  const [anchor, setAnchor] = useState(() => sod(new Date()));
  const [qInput, setQInput] = useState("");
  const q = useDeferredValue(qInput).trim().toLowerCase();
  const [syncing, setSyncing] = useState(false);
  const [pane, setPane] = useState<{ ep: Ep | null; day: { k: string; d: Date } | null; list?: { title: string; items: Ep[] } | null } | null>(null);
  const bars = useProgress(syncing, (k) => k === "agenda-sync");
  const today = useMemo(() => sod(new Date()), []);

  // Épisodes enrichis par la bibliothèque (statut, section) ; sans bibliothèque, valeurs neutres.
  const all = useMemo<Ep[]>(() => episodesDe(data, lib.data), [data, lib.data]);
  const neutral = useMemo(() => all.length > 0 && all.every((e) => !e.known), [all]);

  const base = useCallback((e: Ep) => (!q || meule(e).includes(q)) && (!p.ongoing || e.status === "En cours") && !(p.hidePrev && e.state === "prev"), [q, p.ongoing, p.hidePrev]);
  const passes = useCallback((e: Ep, skip?: FK) => FKS.every((k) => k === skip || !p[k].length || p[k].includes(VAL[k](e))), [p]);
  const counts = useMemo(() => {
    const out = {} as Record<FK, Map<string, number>>;
    for (const k of FKS) { const m = new Map<string, number>(); for (const e of all) if (base(e) && passes(e, k)) { const v = VAL[k](e); if (v) m.set(v, (m.get(v) ?? 0) + 1); } out[k] = m; }
    return out;
  }, [all, base, passes]);
  const names = useMemo(() => {
    const u = (k: FK) => [...new Set([...all.map(VAL[k]), ...p[k]].filter(Boolean))].sort(COLLATEUR_FR.compare);
    return { section: u("section"), source: u("source"), unknown: all.some((e) => !e.known) || p.presence.includes("unknown") };
  }, [all, p.section, p.source, p.presence]);

  const eps = useMemo(() => all.filter((e) => base(e) && passes(e)), [all, base, passes]);

  const byDay = useMemo(() => {
    const m = new Map<string, Ep[]>();
    for (const e of eps) if (e.k) { const l = m.get(e.k); if (l) l.push(e); else m.set(e.k, [e]); }
    for (const l of m.values()) l.sort((a, b) => a.t - b.t || COLLATEUR_FR.compare(a.it.showTitle, b.it.showTitle));
    return m;
  }, [eps]);

  // Période affichée selon la vue
  const wk = useMemo(() => weekStart(anchor), [anchor]);
  const month = useMemo(() => new Date(anchor.getFullYear(), anchor.getMonth(), 1), [anchor]);
  useEffect(() => { if (!agendaMois) return; const [y, m] = jourSel.split("-").map(Number); if (y !== month.getFullYear() || m !== month.getMonth() + 1) setJourSel(dk(month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth() ? today : month)); }, [month, agendaMois]); // eslint-disable-line react-hooks/exhaustive-deps
  const tlStart = useMemo(() => addDays(today, -Math.round(p.zoom * 30.5 * 0.12)), [today, p.zoom]);
  const period = useMemo(() => {
    if (vue === "week" && !agendaMois) return { from: wk, to: addDays(wk, 7), nav: weekLabel(wk, today), label: `${wk.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} – ${addDays(wk, 6).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}` };
    if (vue === "month" || vue === "posters" || agendaMois) return { from: month, to: new Date(month.getFullYear(), month.getMonth() + 1, 1), nav: monthLabel(month), label: monthLabel(month) };
    if (vue === "timeline") return { from: tlStart, to: addDays(tlStart, Math.round(p.zoom * 30.5)), nav: "", label: `${p.zoom} mois` };
    // Téléphone : liste continue, de la semaine passée aux sorties à venir (ouverte sur aujourd'hui).
    if (portrait) return { from: addDays(today, -7), to: addDays(today, 60), nav: "", label: "Liste" };
    const days = p.range === "today" ? 1 : p.range === "week" ? 7 : p.range === "month" ? 31 : 60;
    return { from: today, to: addDays(today, days), nav: "", label: RANGES.find((r) => r[0] === p.range)![1] };
  }, [vue, p.range, p.zoom, wk, month, tlStart, today, portrait]);

  const inPeriod = useMemo(() => eps.filter((e) => e.d && e.d >= period.from && e.d < period.to), [eps, period]);
  const listGroups = useMemo(() => {
    if (vue !== "list") return [];
    const m = new Map<string, { title: string; items: Ep[] }>();
    for (const e of inPeriod) { const k = e.k!; if (!m.has(k)) m.set(k, { title: dayTitle(e.d!, today), items: [] }); m.get(k)!.items.push(e); }
    const g = [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => ({ ...v, items: v.items.sort((a, b) => a.t - b.t) }));
    if (portrait || p.range === "soon" || p.range === "month") { const nd = eps.filter((e) => !e.d); if (nd.length) g.push({ title: "Date à confirmer", items: nd }); }
    return g;
  }, [vue, p.range, inPeriod, eps, today, portrait]);
  const postDays = useMemo<[string, Date, Ep[]][]>(() => vue !== "posters" ? [] : [...new Set(inPeriod.map((e) => e.k!))].sort().map((k) => [k, inPeriod.find((e) => e.k === k)!.d!, byDay.get(k)!]), [vue, inPeriod, byDay]);

  const lines = useMemo<Line[]>(() => {
    if (vue !== "timeline") return [];
    const by = new Map<string, Line & { status: string }>();
    for (const e of eps) {
      if (!e.d) continue;
      let l = by.get(e.it.ratingKey);
      if (!l) by.set(e.it.ratingKey, l = { key: e.it.ratingKey, title: e.it.showTitle, next: null, eps: [], status: e.status });
      if (e.d >= period.from && e.d < period.to) l.eps.push(e);
      if (e.d >= today && (l.next === null || e.t < l.next)) l.next = e.t;
    }
    let out = [...by.values()];
    if (!p.allSeries) out = out.filter((l) => l.next !== null && (!lib.data || by.get(l.key)!.status === "En cours"));
    return out.sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || a.title.localeCompare(b.title, "fr"));
  }, [vue, p.allSeries, eps, period, today, lib.data]);
  const tlCount = useMemo(() => lines.reduce((n, l) => n + l.eps.length, 0), [lines]);

  const count = vue === "timeline" ? tlCount : vue === "list" ? listGroups.reduce((n, g) => n + g.items.length, 0) : inPeriod.length;
  const nextEp = useMemo(() => eps.filter((e) => e.d && e.d >= today).sort((a, b) => a.t - b.t)[0], [eps, today]);

  const shift = (dir: number) => setAnchor(vue === "week" && !agendaMois ? addDays(anchor, 7 * dir) : new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1));
  // « Aujourd'hui » : revient à la période du jour ET amène la date du jour à l'écran (même si l'on y était déjà).
  const racine = useRef<HTMLDivElement>(null);
  const [allerAuj, setAllerAuj] = useState(0);
  const goToday = () => { setAnchor(today); setJourSel(dk(today)); setAllerAuj((n) => n + 1); };
  useEffect(() => {
    if (!allerAuj) return;
    const id = requestAnimationFrame(() => {
      const r = racine.current; if (!r) return;
      const frise = r.querySelector<HTMLElement>("[data-frise]");
      if (frise) frise.scrollTo({ left: Math.max(0, Number(frise.dataset.tx) - frise.clientWidth / 3), behavior: "smooth" });
      const page = r.closest<HTMLElement>("main > div"), el = r.querySelector<HTMLElement>("[data-aujourdhui]");
      if (!page) return;
      let haut = 0;
      if (el) for (let n: HTMLElement | null = el; n && n !== page; n = n.offsetParent as HTMLElement | null) haut += n.offsetTop;
      const bandeau = r.querySelector<HTMLElement>(".psp-bandeau")?.offsetHeight ?? 0;
      page.dataset.auto = "";
      // Saut immédiat : un défilement en douceur serait pris pour celui de l'utilisateur et replierait l'en-tête.
      page.scrollTo({ top: el ? Math.max(0, haut - bandeau - 8) : 0, behavior: "auto" });
    });
    return () => cancelAnimationFrame(id);
  }, [allerAuj]);
  // Téléphone, Liste : à l'ouverture (et une fois les épisodes chargés), elle se place sur aujourd'hui.
  const placeListe = useRef(false);
  useEffect(() => { if (!portrait || vue !== "list") { placeListe.current = false; return; } if (loading || placeListe.current) return; placeListe.current = true; setAllerAuj((n) => n + 1); }, [portrait, vue, loading]);
  const periodRef = useRef<(e: Event) => void>(() => {});
  periodRef.current = (e) => {
    if (vue !== "week" && vue !== "month" && vue !== "posters") return;
    e.preventDefault();
    shift((e as CustomEvent<number>).detail);
  };
  useEffect(() => { const h = (e: Event) => periodRef.current(e); window.addEventListener(PERIOD_EVENT, h); return () => window.removeEventListener(PERIOD_EVENT, h); }, []);
  const goNext = () => { if (!nextEp?.d) return; setAnchor(sod(nextEp.d)); if (vue === "list" || vue === "timeline") set({ view: "week" }); };
  const openDay = useCallback((k: string, d: Date) => setPane({ ep: null, day: { k, d } }), []);
  const closePane = useCallback(() => setPane(null), []);
  // Série d'ami : clé « ami:<id de série> » (les clés Plex ne sont pas uniques entre serveurs).
  const libId = useCallback((rk: string) => {
    const ami = /^ami:(\d+)$/.exec(rk);
    return ami ? lib.data?.find((x) => x.partage && x.id === Number(ami[1])) : lib.data?.find((x) => !x.partage && x.rating_key === rk);
  }, [lib.data]);
  const [sheet, setSheet] = useState<Show | null>(null);
  // Un clic sur un épisode ouvre la fiche de la série (comme dans la Bibliothèque) ; repli sur le volet si la série n'y est plus.
  const openEp = useCallback((e: Ep) => {
    const s = libId(e.it.ratingKey);
    if (s) setSheet(s); else setPane((x) => ({ ep: e, day: x?.day ?? null, list: x?.list ?? null }));
  }, [libId]);
  const openAudit = useCallback((e: Ep) => { const s = libId(e.it.ratingKey); if (!s) return; saveLS("psp.audit.open", { id: s.id, title: s.title }); setPane(null); goPage("audit"); }, [libId]);
  const openLibrary = useCallback((e: Ep) => {
    // Série d'un ami en pause ou injoignable : masquée de la Bibliothèque, on le dit au lieu d'ouvrir une page vide.
    if (e.it.chez && !libId(e.it.ratingKey)) { notify(`Le serveur de ${texteAmi(e.it.chez)} est en pause : la série réapparaîtra quand il répondra.`, "err"); return; }
    saveLS("psp.library.open", e.it.ratingKey); setPane(null); location.hash = "library";
  }, [libId, notify]);

  const toggle = (k: FK, v: string) => set({ [k]: p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v] } as Partial<Prefs>);
  const nFilters = FKS.reduce((n, k) => n + p[k].length, 0) + (p.ongoing ? 1 : 0) + (p.hidePrev ? 1 : 0);
  const reset = () => { set({ status: [], section: [], source: [], presence: [], kind: [], ongoing: false, hidePrev: false }); setQInput(""); };
  const narrow = useMedia(ECRAN_TEL);
  const phone = useMedia("(max-width: 699px)");
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useEffect(() => { if (!narrow) setDrawer(false); }, [narrow]);
  const showPanel = narrow ? drawer : p.panel;

  const filtersBtn = () => (narrow ? setDrawer(true) : set({ panel: !p.panel }));
  const filtersRef = useRef(filtersBtn);
  filtersRef.current = filtersBtn;
  useEffect(() => { const h = () => filtersRef.current(); window.addEventListener(FILTERS_EVENT, h); return () => window.removeEventListener(FILTERS_EVENT, h); }, []);

  const sync = async () => {
    setSyncing(true);
    try { const r = await api.syncAgenda(); notify(`Dates mises à jour : ${plural(r.syncedCount, "série")}, ${plural(r.failedCount, "échec")}`); reload(); lib.reload(); }
    catch (e) { notify(errText(e), "err"); } finally { setSyncing(false); }
  };

  const [sOpen, setSOpen] = useState(false);
  usePublishBadge("agenda", nFilters, !!qInput.trim());
  useTabAction((a) => { if (a === "today") goToday(); else if (a === "search") flushSync(() => setSOpen(true)); else if (a.startsWith("v-")) set({ view: a.slice(2) as View }); });
  const [stripOpen, setStripOpen] = useState<boolean>(() => { const v = loadLS<unknown>(STRIP_KEY, null); return typeof v === "boolean" ? v : !matchMedia("(max-width: 699px)").matches; });
  const toggleStrip = useCallback(() => setStripOpen((o) => { saveLS(STRIP_KEY, !o); return !o; }), []);
  // Bandeau « Prochaines sorties » : uniquement les séries favorites (étoile dans leur fiche).
  const favoris = useMemo(() => new Set((lib.data ?? []).filter((s) => s.favorite && !s.partage).map((s) => s.rating_key)), [lib.data]);
  const nextItems = useMemo(() => eps.filter((e) => e.d && e.d >= today && favoris.has(e.it.ratingKey)).sort((a, b) => a.t - b.t || COLLATEUR_FR.compare(a.it.showTitle, b.it.showTitle)).slice(0, 8), [eps, today, favoris]);
  const searchBox = (
    <>
      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 tel:left-3.5 text-zinc-400" />
      <input type="search" data-search autoFocus={narrow} aria-label="Rechercher un épisode" placeholder="Rechercher…" value={qInput} onChange={(e) => setQInput(e.target.value)} className="h-8 w-28 border focus:w-44 transition-[width] pl-7 pr-2 text-xs placeholder:text-zinc-400 tel:h-11 tel:w-full tel:focus:w-full rounded-full border-transparent bg-zinc-900 tel:pl-9 tel:pr-4" />
    </>
  );
  const counterText = vue === "timeline" ? `${count} épisode${count > 1 ? "s" : ""} · ${lines.length} série${lines.length > 1 ? "s" : ""}` : `${count} épisode${count > 1 ? "s" : ""}`;
  useEffect(() => { if (!loading && !error) dernierCompteur = counterText; }, [loading, error, counterText]);
  // Pendant le chargement, le compteur et l'aide gardent leur place (invisibles) : les flèches de période ne bougent pas à l'arrivée des données.
  const counter = (
    <span role="status" aria-live="polite" className="whitespace-nowrap text-xs text-zinc-400">
      {loading ? <span aria-hidden="true" className="invisible">{court(dernierCompteur)}</span> : court(counterText)}
    </span>
  );
  const help = loading ? <span className="invisible"><LegendHelp neutral={neutral} /></span> : !error && all.length > 0 ? <LegendHelp neutral={neutral} /> : null;

  const dayList = pane?.list ? pane.list.items : pane?.day ? byDay.get(pane.day.k) ?? [] : null;
  const dateView = vue !== "timeline";
  const chips: [string, () => void][] = [
    ...FKS.flatMap((k) => p[k].map((v): [string, () => void] => [LBL[v] ?? v, () => toggle(k, v)])),
    ...(p.ongoing ? [["En cours uniquement", () => set({ ongoing: false })] as [string, () => void]] : []),
    ...(p.hidePrev ? [["Sans prévisionnels", () => set({ hidePrev: false })] as [string, () => void]] : []),
  ];

  // Mois et Semaine tiennent dans la hauteur de l'écran (PC) : on voit toujours tout le calendrier et les prochaines sorties.
  const fit = vue === "month" || vue === "week";
  return (
    <div ref={racine} className={cx("flex flex-col", fit && "pc:h-[calc(100dvh-6.6rem)] pc:min-h-[520px]")}>
      <div className="sticky top-0 z-20 psp-bandeau -mx-4 -mt-4 mb-3 border-zinc-800 bg-zinc-950/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:-mt-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {!narrow && <Button onClick={filtersBtn} aria-label={`Filtres${nFilters ? ` (${nFilters})` : ""}`} aria-haspopup={narrow ? "dialog" : undefined} aria-pressed={narrow ? undefined : p.panel} variant={nFilters ? "primary" : "default"} title="Filtres (F)" className={cx("h-8 tel:h-11 max-[699px]:min-w-11 max-[699px]:justify-center max-[699px]:px-1.5", !nFilters && "bg-zinc-900")}><SlidersHorizontal className="h-3.5 w-3.5" /><span className="max-[699px]:hidden">Filtres</span>{nFilters ? <span>({nFilters})</span> : null}</Button>}
          {/* Téléphone : les vues sont dans le menu Planning de la barre du bas. */}
          <div role="group" aria-label="Vue" className="flex items-center tel:hidden gap-0.5 border p-0.5 rounded-full border-transparent bg-zinc-900">
            {VIEWS.map(([k, l, Icon]) => (
              <button key={k} type="button" aria-pressed={vue === k} aria-label={l} title={l} onClick={() => set({ view: k })}
                className={cx("inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] tel:h-11 tel:w-11", vue === k ? "bg-[#F27D26] px-2.5 font-semibold text-zinc-950 max-[1099px]:px-0 max-[1099px]:w-8" : "w-8 text-zinc-300 hover:text-[#F27D26]")}>
                <Icon className="h-4 w-4 shrink-0" />{vue === k && <span className="max-[1099px]:hidden">{l}</span>}
              </button>
            ))}
          </div>
          <div className="flex min-w-0 items-center gap-1 tel:flex-1">
            {(vue === "week" || vue === "month" || vue === "posters") && (
              <div role="group" aria-label="Période affichée" className="flex min-w-0 items-center gap-1 tel:flex-1">
                <Button aria-label="Période précédente" onClick={() => shift(-1)} className="h-8 px-2 tel:h-11 tel:w-11 tel:justify-center bg-zinc-900"><ChevronLeft className="h-4 w-4" /></Button>
                <span className="min-w-[7rem] whitespace-nowrap text-center text-sm font-semibold tel:min-w-0 max-[699px]:whitespace-normal max-[699px]:text-xs max-[699px]:leading-tight tel:flex-1">{period.nav}</span>
                <Button aria-label="Période suivante" onClick={() => shift(1)} className="h-8 px-2 tel:h-11 tel:w-11 tel:justify-center bg-zinc-900"><ChevronRight className="h-4 w-4" /></Button>
                <Button onClick={goToday} aria-label="Aujourd'hui" title="Aujourd'hui" className="h-8 tel:h-11 max-[699px]:w-11 max-[699px]:justify-center max-[699px]:px-0 bg-zinc-900 tel:hidden"><CalendarCheck className="hidden h-4 w-4 max-[699px]:block" /><span className="max-[699px]:hidden">Aujourd'hui</span></Button>
              </div>
            )}
            {vue === "list" && !portrait && (
              <MoreMenu label="Plage de dates" actif={period.label} trigger={<>{period.label}<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /></>}
                items={RANGES.map(([k, l]) => ({ label: l, onSelect: () => set({ range: k }) }))} />
            )}
            {vue === "timeline" && (
              <>
                <div role="group" aria-label="Zoom" className="flex items-center gap-1">
                  {([1, 3, 6] as const).map((z) => <Button key={z} variant={p.zoom === z ? "primary" : "default"} aria-pressed={p.zoom === z} onClick={() => set({ zoom: z })} className={cx("h-8 tel:h-11", p.zoom !== z && "bg-zinc-900")}>{z} mois</Button>)}
                </div>
                <label className="ml-1 flex min-h-8 items-center gap-2 text-xs text-zinc-400 tel:min-h-11">
                  <input type="checkbox" checked={p.allSeries} onChange={(e) => set({ allSeries: e.target.checked })} className="accent-[#F27D26]" />Toutes les séries
                </label>
              </>
            )}
            {!chips.length && <div className="ml-2 flex items-center gap-1 tel:ml-0">{!narrow && counter}{help}</div>}
          </div>
          <div className="ml-auto flex items-center gap-1">
            {syncing && <RefreshCw role="status" aria-label="Mise à jour des dates en cours" className="h-4 w-4 animate-spin text-[#F27D26]" />}
            {!narrow && searchBox}
            <MoreMenu label="Plus d'actions" items={[{ label: "Mettre à jour les dates", info: "Récupère les dates de sortie à jour auprès du site de suivi (TVMaze ou BetaSeries), pour toutes vos séries.", icon: <CalendarSync className="h-3.5 w-3.5" />, disabled: syncing, onSelect: sync }]} />
          </div>
          {narrow && (sOpen || qInput) && (
            <div className="relative order-2 flex w-full items-center gap-1">
              {searchBox}
              <button type="button" aria-label="Fermer la recherche" onClick={() => { setSOpen(false); setQInput(""); }} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-zinc-300 hover:text-[#F27D26]"><X className="h-4 w-4" /></button>
            </div>
          )}
        </div>
        {chips.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5" aria-label="Filtres actifs">
            {chips.map(([l, rm]) => (
              <button key={l} type="button" onClick={rm} aria-label={`Retirer le filtre ${l}`} className="inline-flex min-h-7 items-center gap-1 rounded-full border px-2 text-xs text-[#F27D26] hover:bg-[#F27D26]/20 tel:min-h-11 border-transparent bg-[#F27D26]/15 tel:px-3.5">{l}<X className="h-3 w-3" /></button>
            ))}
            <button type="button" onClick={reset} className="inline-flex min-h-7 items-center gap-1 text-xs text-zinc-400 hover:text-[#F27D26] tel:min-h-11"><FilterX className="h-3 w-3" />Réinitialiser les filtres</button>
            <div className="ml-auto flex items-center gap-1">{!narrow && counter}{help}</div>
          </div>
        )}
      </div>

      {bars.map(([k, s]) => <div key={k} className="mb-3"><ProgressBar value={s.current} max={s.total} label={s.label} /></div>)}

      <div className={cx("flex gap-4", fit ? "items-start pc:min-h-0 pc:flex-1 pc:items-stretch" : "items-start")}>
        {showPanel && <PlanningPanel nRes={inPeriod.length} p={p} counts={counts} names={names} toggle={toggle} set={set} onClose={closeDrawer} drawer={narrow} onReset={reset} nFilters={nFilters} />}
        <div className={cx("min-w-0 flex-1", fit && "pc:flex pc:min-h-0 pc:flex-col")}>
      {!loading && !error && all.length > 0 && <NextStrip items={nextItems} today={today} open={stripOpen} onToggle={toggleStrip} onEp={openEp} />}

      {loading && <Loading />}
      {error && <ErrorBox error={error} retry={reload} />}
      {!loading && !error && !all.length && <Empty>Aucun épisode dans le planning.<br />{mode.autonome ? <>Connectez Plex et choisissez vos bibliothèques dans « {PAGE_NAMES.synchro} », puis touchez « Actualiser ».<br /><Button variant="primary" onClick={() => goPage("tools")} className="mt-2">Ouvrir {PAGE_NAMES.synchro}</Button></> : <>Ajoutez des séries, puis utilisez « ⋯ » › « Mettre à jour les dates ».</>}</Empty>}
      {!loading && !error && all.length > 0 && count === 0 && vue !== "week" && vue !== "month" && (
        <Empty>Aucun épisode sur cette période.{nextEp && <Button variant="primary" onClick={goNext} className="mt-1"><Clock className="h-3.5 w-3.5" />Aller à la prochaine sortie</Button>}</Empty>
      )}
      {!loading && !error && all.length > 0 && count === 0 && (vue === "week" || vue === "month") && (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">Aucun épisode sur cette période.{nextEp && <Button onClick={goNext}><Clock className="h-3.5 w-3.5" />Aller à la prochaine sortie</Button>}</p>
      )}

      {!loading && !error && all.length > 0 && (
        <div className={fit ? "pc:min-h-0 pc:flex-1" : undefined}>
          {vue === "week" && (agendaMois ? <AgendaMois month={month} byDay={byDay} today={today} sel={jourSel} onSel={setJourSel} onEp={openEp} /> : <WeekView start={wk} byDay={byDay} today={today} onEp={openEp} onDay={openDay} />)}
          {vue === "month" && <MonthView month={month} byDay={byDay} today={today} onDay={openDay} />}
          {vue === "posters" && count > 0 && <PostersView days={postDays} today={today} onEp={openEp} />}
          {vue === "timeline" && count + lines.length > 0 && lines.length > 0 && <TimelineView lines={lines} start={tlStart} zoom={p.zoom} today={today} onEp={openEp} />}
          {vue === "list" && (
            <div className="space-y-5">
              {listGroups.map((g, gi) => (
                <section key={g.title} data-aujourdhui={gi === listGroups.findIndex((x) => x.items[0]?.d && sod(x.items[0].d) >= today) ? "" : undefined}>
                  <h2 className="mb-2 text-xs font-bold uppercase tracking-wide tel:px-1 tel:text-sm tel:normal-case tel:tracking-normal text-zinc-100">{g.title}</h2>
                  <ul className="space-y-1.5">
                    {g.items.map((e) => (
                      <li key={e.uid}>
                        <button type="button" onClick={() => openEp(e)} className={cx("flex min-h-[60px] w-full items-center gap-3 p-2 text-left rounded-2xl bg-zinc-900/70 tel:p-2.5 hover:ring-1 hover:ring-[#F27D26]/70", e.state === "have" ? "" : e.state === "prev" ? "" : "border-l-[#F27D26]")}>
                          {e.it.thumb ? <img src={e.it.thumb} alt="" loading="lazy" decoding="async" className="h-14 w-10 rounded-lg object-cover" /> : <div className="h-14 w-10 rounded-lg bg-zinc-800" />}
                          <StateDot state={e.state} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{e.it.showTitle}</span>
                            <span className="block truncate text-xs text-zinc-400">{e.code} {e.it.episodeTitle}</span>
                          </span>
                          {e.state === "prev" && <span className="px-1.5 py-0.5 text-xs uppercase tracking-wide text-[#F27D26] rounded-full bg-[#F27D26]/15 tel:px-2 tel:normal-case tel:tracking-normal"><Clock className="mr-1 inline h-3 w-3" />Prévisionnel</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
        </div>
      </div>
      {dateView && !loading && !error && <span className="sr-only">{period.label}</span>}

      {sheet && (
        <SeriesHost key={sheet.id} show={sheet} onClose={() => setSheet(null)}
          onPatch={(id, pt) => lib.setData((d) => d && d.map((x) => (x.id === id ? { ...x, ...pt } : x)))} onReload={lib.reload}
          onRemoved={(id) => lib.setData((d) => d && d.filter((x) => x.id !== id))} />
      )}
      {pane && (pane.ep || dayList) && (
        <DetailPane showId={pane.ep ? libId(pane.ep.it.ratingKey)?.id : undefined} ep={pane.ep} dayList={dayList} dayLabel={pane.list ? pane.list.title : pane.day ? fmtLong(pane.day.d) : ""} today={pane.list ? today : undefined} onClose={closePane}
          onPick={openEp} onBack={pane.ep && (pane.day || pane.list) ? () => setPane({ ep: null, day: pane.day, list: pane.list }) : null} onLibrary={openLibrary} onAudit={pane.ep && libId(pane.ep.it.ratingKey) ? openAudit : undefined} />
      )}
    </div>
  );
}

type PanelProps = { nRes: number; p: Prefs; counts: Record<FK, Map<string, number>>; names: { section: string[]; source: string[]; unknown: boolean }; toggle: (k: FK, v: string) => void; set: (x: Partial<Prefs>) => void; onClose: () => void; drawer: boolean; onReset: () => void; nFilters: number; extra?: React.ReactNode };

function PanelBody({ p, counts, names, toggle, set, onReset, nFilters, extra, drawer }: PanelProps) {
  const n = (k: FK, v: string) => counts[k].get(v) ?? 0;
  const Check = ({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) => (
    <label className="flex min-h-8 cursor-pointer items-center gap-2 px-1.5 text-xs text-zinc-300 hover:text-[#F27D26] has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-[#F27D26] tel:min-h-11 rounded-xl hover:bg-zinc-800">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="accent-[#F27D26]" />{label}
    </label>
  );
  return (
    <>
      {extra}
      <Group title="Statut">{STATUS_ORDER.map((v) => <FacetRow key={v} label={v} dot={v} count={n("status", v)} on={p.status.includes(v)} onClick={() => toggle("status", v)} />)}</Group>
      {names.section.length > 0 && <Group title="Section">{names.section.map((v) => <FacetRow key={v} label={v} count={n("section", v)} on={p.section.includes(v)} onClick={() => toggle("section", v)} />)}</Group>}
      {names.source.length > 1 && <Group title="Source">{names.source.map((v) => <FacetRow key={v} label={v} count={n("source", v)} on={p.source.includes(v)} onClick={() => toggle("source", v)} />)}</Group>}
      <Group title="Présence dans Plex" info="Dit si l'épisode est déjà sur votre serveur Plex, pas encore arrivé, ou si la présence n'a pas pu être vérifiée.">{PRES.filter(([v]) => v !== "unknown" || names.unknown).map(([v, l]) => <FacetRow key={v} label={l} count={n("presence", v)} on={p.presence.includes(v)} onClick={() => toggle("presence", v)} />)}</Group>
      <Group title="Type d'entrée" info={<><b className="text-zinc-100">Prévisionnels</b> : épisodes dont la date est estimée, pas encore confirmée par le site de suivi.</>}>{KINDS.map(([v, l]) => <FacetRow key={v} label={l} count={n("kind", v)} on={p.kind.includes(v)} onClick={() => toggle("kind", v)} />)}</Group>
      <Group title="Options" resume={[p.ongoing && "En cours uniquement", p.hidePrev && "Masquer prévisionnels"].filter((x): x is string => !!x)}>
        <Check on={p.ongoing} label="En cours uniquement" onChange={(v) => set({ ongoing: v })} />
        <Check on={p.hidePrev} label="Masquer prévisionnels" onChange={(v) => set({ hidePrev: v })} />
      </Group>
      {!drawer && nFilters > 0 && <Button variant="ghost" onClick={onReset} className="w-full justify-center"><FilterX className="h-3.5 w-3.5" />Réinitialiser</Button>}
    </>
  );
}

function PlanningDrawer(props: PanelProps) {
  return (
    <Modal title="Filtres" onClose={props.onClose} form footer={<DrawerFoot n={props.nFilters} nRes={props.nRes} onReset={props.onReset} onClose={props.onClose} />}>
      <FoldGroups><PanelBody {...props} /></FoldGroups>
    </Modal>
  );
}

function PlanningPanel(props: PanelProps) {
  if (props.drawer) return <PlanningDrawer {...props} />;
  return (
    <aside aria-label="Filtres" className="sticky top-14 max-h-[calc(100dvh-8rem)] w-[190px] shrink-0 self-start overflow-y-auto overscroll-contain pr-1">
      <PanelBody {...props} />
    </aside>
  );
}

