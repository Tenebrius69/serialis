import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent as RKeyboardEvent } from "react";
import { Search, SlidersHorizontal, RefreshCw, FilterX, CalendarCheck, ChevronUp, Ellipsis, LayoutGrid, List, LogIn, Captions, ArrowUpDown, GitCompare, CalendarRange, Check, LayoutDashboard, ListChecks, Rows3, ScanSearch } from "lucide-react";
import { mode } from "../shared/mode";
import { cx, loadLS, saveLS, useBadge } from "../shared/ui";

/** Barre du bas (téléphone) : navigation par onglets, plus un petit bandeau d'actions (second toucher ou appui long) sur Bibliothèque, Planning et Audit. */
export type TabKey = "search" | "filters" | "refresh" | "reset" | "view" | "sort" | "today" | "connect" | "compare" | "streams" | "v-list" | "v-week" | "v-posters" | "v-month" | "v-timeline" | "v-dash" | "v-suivi" | "v-episodes" | "v-ident";
type Icon = ComponentType<{ className?: string }>;
const SEARCH: [TabKey, string, Icon] = ["search", "Rechercher", Search];
const FILTERS: [TabKey, string, Icon] = ["filters", "Filtrer", SlidersHorizontal];
// Ordre du pouce vers le haut : le premier choix est en bas de la colonne. Chercher, filtrer, effacer, puis les réglages, puis les actions rares.
const ACTIONS: Record<string, [TabKey, string, Icon][]> = {
  library: [SEARCH, FILTERS, ["reset", "Effacer", FilterX], ["view", "Liste", List], ["sort", "Trier", ArrowUpDown], ["refresh", "Actualiser", RefreshCw]],
  agenda: [SEARCH, FILTERS, ["today", "Aujourd'hui", CalendarCheck], ["v-list", "Liste", List], ["v-week", "Agenda", CalendarRange], ["v-posters", "Affiches", LayoutGrid]],
  audit: [SEARCH, FILTERS, ["v-dash", "Bilan", LayoutDashboard], ["v-suivi", "À suivre", ListChecks], ["v-episodes", "Épisodes", Rows3], ["v-ident", "Identification", ScanSearch]],
  // Version autonome : la page est « Synchronisation », sans Comparer ni Pistes (outils du PC).
  ...(mode.autonome ? {} : { tools: [["connect", "Connexion", LogIn], ["compare", "Comparer", GitCompare], ["streams", "Pistes", Captions]] as [TabKey, string, Icon][] }),
};
/** Pages dont le menu d'appui long sert à filtrer et chercher (l'astuce et les libellés le disent). */
const FILTRABLE = (id: string) => id !== "tools";
const HOLD_MS = 450, MOVE_PX = 10, HINT_KEY = "psp.tabhint";
const plural = (n: number) => (n > 1 ? "s" : "");

export interface TabDef { id: string; label: string; icon: Icon }
interface Props { tabs: TabDef[]; current: string; plusActive: boolean; plusOpen: boolean; onGo: (id: string) => void; onPlus: () => void; onChoose: (id: string, k: TabKey) => void }

const hitItem = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-tabmenu] button:not(:disabled)") ?? null;

export default function TabBar({ tabs, current, plusActive, plusOpen, onGo, onPlus, onChoose }: Props) {
  const [menu, setMenu] = useState<{ id: string; x: number } | null>(null);
  const [pressing, setPressing] = useState<string | null>(null);
  const [hint, setHint] = useState(() => loadLS<boolean>(HINT_KEY, false) !== true);
  const menuRef = useRef(menu); menuRef.current = menu;
  const menuEl = useRef<HTMLDivElement>(null);
  const navEl = useRef<HTMLElement>(null);
  const press = useRef<{ id: string; pid: number; x: number; y: number; tenu: boolean; t: ReturnType<typeof setTimeout> } | null>(null);
  const endedAt = useRef(0);
  const watcher = useRef<{ destroy: () => void } | null>(null);
  const focusFirst = useRef(false);
  const choose = useRef(onChoose); choose.current = onChoose;

  const seeHint = () => { if (hint) { setHint(false); saveLS(HINT_KEY, true); } };
  // L'astuce ne s'affiche qu'une fois et se ferme seule au bout de 8 s.
  useEffect(() => { if (!hint) return; const id = setTimeout(() => { setHint(false); saveLS(HINT_KEY, true); }, 8000); return () => clearTimeout(id); }, [hint]);
  const unwatch = () => { try { watcher.current?.destroy(); } catch { /* déjà détruit */ } watcher.current = null; };
  const closeMenu = (back: boolean) => {
    const m = menuRef.current;
    if (!m) return;
    menuRef.current = null; setMenu(null); unwatch();
    if (back) navEl.current?.querySelector<HTMLElement>(`[data-id="${m.id}"]`)?.focus({ preventScroll: true });
  };
  const openMenu = (id: string, btn: HTMLElement, focus: boolean) => {
    if (!ACTIONS[id]) return;
    unwatch();
    const r = btn.getBoundingClientRect();
    const x = r.left + r.width / 2;
    focusFirst.current = focus;
    const m = { id, x }; menuRef.current = m; setMenu(m); seeHint();
    // Retour d'Android : sans CloseWatcher, pas d'entrée d'historique (les adresses #page ne doivent pas être perturbées).
    try { const CW = (window as unknown as { CloseWatcher?: new () => { destroy: () => void; onclose: (() => void) | null } }).CloseWatcher; if (CW) { const w = new CW(); w.onclose = () => closeMenu(true); watcher.current = w; } } catch { /* non pris en charge */ }
  };
  const pick = (k: TabKey) => { const m = menuRef.current; if (!m) return; closeMenu(false); choose.current(m.id, k); };

  useEffect(() => {
    if (menu && focusFirst.current) { focusFirst.current = false; menuEl.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true }); }
  }, [menu]);
  useEffect(() => { closeMenu(false); }, [current]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { unwatch(); if (press.current) clearTimeout(press.current.t); }, []);
  useEffect(() => {
    if (!menu) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); closeMenu(true); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps

  // Appui long : annulé si le doigt bouge de plus de 10 px ; ensuite glisser jusqu'au choix puis relâcher, ou relâcher et toucher.
  const vise = (x: number, y: number) => {
    const o = hitItem(x, y);
    menuEl.current?.querySelectorAll("button").forEach((b) => { if (b === o) b.setAttribute("data-vise", ""); else b.removeAttribute("data-vise"); });
    return o;
  };
  const cancelPress = () => { const p = press.current; if (p) clearTimeout(p.t); press.current = null; setPressing(null); };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.pid) return;
      if (!p.tenu) { if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_PX) cancelPress(); return; }
      vise(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.pid) return;
      if (p.tenu) {
        endedAt.current = Date.now();
        const o = vise(e.clientX, e.clientY);
        if (o?.dataset.k) pick(o.dataset.k as TabKey);
        else if (document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-tabmenu], [data-tabbar]")) menuEl.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
        else closeMenu(true);
      }
      cancelPress();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancelPress);
    return () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", cancelPress); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const down = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (!ACTIONS[id] || !e.isPrimary || e.button !== 0) return;
    cancelPress();
    const btn = e.currentTarget;
    const t = setTimeout(() => {
      const p = press.current;
      if (!p) return;
      p.tenu = true; setPressing(null);
      try { navigator.vibrate?.(12); } catch { /* pas de vibreur */ }
      openMenu(id, btn, false);
    }, HOLD_MS);
    press.current = { id, pid: e.pointerId, x: e.clientX, y: e.clientY, tenu: false, t };
    setPressing(id);
  };
  const click = (e: React.MouseEvent<HTMLButtonElement>, id: string) => {
    if (Date.now() - endedAt.current < 400) return;
    // Menu « Plus » ouvert : toucher un onglet le ferme et y va.
    if (plusOpen) { closeMenu(false); onGo(id); return; }
    if (ACTIONS[id] && id === current) { if (menuRef.current?.id === id) closeMenu(true); else openMenu(id, e.currentTarget, true); return; }
    closeMenu(false); onGo(id);
  };
  const keyDown = (e: RKeyboardEvent<HTMLButtonElement>, id: string) => {
    if (ACTIONS[id] && (e.key === "ArrowUp" || e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) { e.preventDefault(); openMenu(id, e.currentTarget, true); }
  };
  const menuKey = (e: RKeyboardEvent) => {
    const l = [...(menuEl.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])], i = l.indexOf(document.activeElement as HTMLElement);
    const n = ({ ArrowUp: i + 1, ArrowDown: i - 1, Home: 0, End: l.length - 1 } as Record<string, number>)[e.key];
    if (n !== undefined && l.length) { e.preventDefault(); l[(n + l.length) % l.length].focus(); }
    else if (e.key === "Tab") closeMenu(true);
  };

  return (
    <>
      {menu && <div className="fixed inset-0 z-[32] bg-black/45 pc:hidden" onClick={() => closeMenu(true)} aria-hidden="true" />}
      {menu && <TabMenu menu={menu} label={tabs.find((t) => t.id === menu.id)?.label ?? ""} elRef={menuEl} onKey={menuKey} onPick={pick} />}
      {hint && !menu && ACTIONS[current] && FILTRABLE(current) && (
        <div className="fixed inset-x-3 z-20 flex items-center gap-2 rounded-3xl bg-zinc-800 py-1.5 pl-4 pr-1.5 text-xs shadow-xl shadow-black/60 pc:hidden" style={{ bottom: "calc(var(--psp-bar) + 8px)" }}>
          <span className="flex-1">Astuce : retouchez l'onglet, ou gardez le doigt dessus, pour ses actions.</span>
          <button type="button" onClick={seeHint} className="inline-flex min-h-11 items-center rounded-full bg-[#F27D26]/15 px-4 font-semibold text-[#F27D26] hover:bg-[#F27D26]/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">Compris</button>
        </div>
      )}
      <nav ref={navEl} data-tabbar aria-label="Navigation principale" onContextMenu={(e) => e.preventDefault()}
        className={cx("flex shrink-0 touch-none select-none bg-zinc-950 shadow-[0_-8px_24px_rgba(0,0,0,.45)] [-webkit-touch-callout:none] pc:hidden", menu ? "relative z-[34]" : plusOpen && "relative z-[31]")} style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
        {tabs.map((t) => (
          <Tab key={t.id} t={t} active={current === t.id} menuOpen={menu?.id === t.id} pressing={pressing === t.id}
            onDown={(e) => down(e, t.id)} onClick={(e) => click(e, t.id)} onKeyDown={(e) => keyDown(e, t.id)} />
        ))}
        <button type="button" onClick={() => { closeMenu(false); onPlus(); }} aria-label={plusOpen ? "Fermer le menu Plus" : "Plus : Référentiels, compte et version"} aria-haspopup="true" aria-expanded={plusOpen} aria-controls="menu-principal"
          className={cx("flex h-14 min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-0.5 text-xs [@media(max-height:500px)]:h-11 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:gap-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", plusActive ? "text-[#F27D26]" : "text-zinc-400")}>
          <span className={cx(PILL, plusActive && "bg-[#F27D26]/15")}><Ellipsis className="h-5 w-5" /></span><span>Plus</span>
        </button>
      </nav>
    </>
  );
}

/** Libellés courts, seulement sous les icônes de la barre (l'aria-label garde le nom complet). */
const COURT: Record<string, string> = { library: "Biblio" };
/** Pastille de l'icône : teintée pour l'onglet actif. */
const PILL = "flex items-center justify-center rounded-full px-4 py-1 [@media(max-height:500px)]:px-2 [@media(max-height:500px)]:py-0 transition-colors duration-150 motion-reduce:transition-none";

function Tab({ t, active, menuOpen, pressing, onDown, onClick, onKeyDown }: { t: TabDef; active: boolean; menuOpen: boolean; pressing: boolean; onDown: (e: React.PointerEvent<HTMLButtonElement>) => void; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; onKeyDown: (e: RKeyboardEvent<HTMLButtonElement>) => void }) {
  const has = !!ACTIONS[t.id];
  const b = useBadge(t.id), total = b.n + (b.q ? 1 : 0);
  const label = t.label + (has && total ? `, ${total} filtre${plural(total)} actif${plural(total)}` : "") + (has && active ? (FILTRABLE(t.id) ? ", toucher pour filtrer ou rechercher" : ", toucher pour ouvrir les actions") : "");
  return (
    <button type="button" data-id={t.id} onPointerDown={has ? onDown : undefined} onClick={onClick} onKeyDown={has ? onKeyDown : undefined}
      aria-current={active ? "page" : undefined} aria-label={label} aria-haspopup={has ? "menu" : undefined} aria-expanded={has ? menuOpen : undefined}
      className={cx("relative flex h-14 min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-0.5 text-xs [@media(max-height:500px)]:h-11 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:gap-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", active || menuOpen ? "text-[#F27D26]" : "text-zinc-400")}>
      {has && <span aria-hidden="true" className={cx("pointer-events-none absolute inset-x-3 top-0 h-[3px] origin-left rounded-full bg-[#F27D26]", pressing ? "scale-x-100 transition-transform delay-[120ms] duration-[330ms] ease-linear motion-reduce:transition-none" : "scale-x-0")} />}
      <span className={cx(PILL, (active || menuOpen) && "bg-[#F27D26]/15")}><span className="relative flex">
        <t.icon className="h-5 w-5" />
        {has && <ChevronUp aria-hidden="true" className="absolute right-full top-0.5 mr-0.5 h-2.5 w-2.5 text-zinc-400" />}
        {has && total > 0 && <span aria-hidden="true" className="absolute -right-3.5 -top-1.5 h-[18px] min-w-[18px] rounded-full bg-[#F27D26] px-1 text-center text-xs font-bold leading-[18px] text-zinc-950">{total}</span>}
      </span></span>
      <span className="max-w-full truncate">{COURT[t.id] ?? t.label}</span>
    </button>
  );
}

const COL = 204; // largeur de la colonne (px)
/** Menu en colonne au-dessus de l'onglet : les choix les plus fréquents en bas, près du pouce. */
/** Planning : vue affichée (en portrait, Mois et Frise sont remplacées comme dans la page). */
function vuePlanning(portrait: boolean): string {
  const v = loadLS<{ view?: string }>("psp.planning.prefs", {}).view ?? "week";
  return portrait && (v === "month" || v === "timeline") ? (v === "month" ? "week" : "list") : v;
}
const LIGNE = 50, LIGNES = 5; // 5 choix visibles au plus ; au-delà, la colonne défile
/** Menu en colonne, au centre de l'écran et un peu bas, sous le pouce : les choix les plus fréquents en bas. */
function TabMenu({ menu, label, elRef, onKey, onPick }: { menu: { id: string; x: number }; label: string; elRef: React.RefObject<HTMLDivElement | null>; onKey: (e: RKeyboardEvent) => void; onPick: (k: TabKey) => void }) {
  const b = useBadge(menu.id), total = b.n + (b.q ? 1 : 0);
  const [enListe] = useState(() => loadLS<{ view?: string }>("psp.library.prefs", {}).view === "list");
  const [vue] = useState(() => (menu.id === "audit" ? loadLS<string>("psp.audit.vue", "dash") : vuePlanning(true)));
  const items = ACTIONS[menu.id];
  const [plus, setPlus] = useState(false);
  const mesure = (el: HTMLDivElement | null) => { if (el) setPlus(el.scrollHeight - el.clientHeight + el.scrollTop > 4); };
  return (
    <div ref={elRef} data-tabmenu role="menu" aria-orientation="vertical" aria-label={`Actions : ${label}`} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}
      className="psp-tabmenu fixed z-[33] select-none rounded-3xl bg-zinc-800 p-1.5 shadow-2xl shadow-black [-webkit-touch-callout:none] pc:hidden"
      style={{ bottom: "calc(var(--psp-bar) + 14dvh)", left: `max(8px, calc(50% - ${COL / 2}px))`, width: COL }}>
      {plus && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-6 items-start justify-center rounded-t-3xl bg-gradient-to-b from-zinc-800 to-transparent pt-0.5 text-zinc-400"><ChevronUp className="h-4 w-4" /></div>}
      <div ref={mesure} onScroll={(e) => mesure(e.currentTarget)} className="psp-defile flex touch-pan-y snap-y snap-mandatory flex-col-reverse gap-0.5 overflow-y-auto overscroll-contain" style={{ maxHeight: LIGNE * LIGNES + 2 * (LIGNES - 1) }}>
        {items.map(([k, text0, I0]) => {
          // Bibliothèque : l'entrée propose l'affichage qui n'est pas en cours. Planning : la vue en cours est cochée.
          const versGrille = k === "view" && enListe, text = versGrille ? "Affiches" : text0, I = versGrille ? LayoutGrid : I0;
          const off = k === "reset" && total === 0, n = k === "filters" ? b.n : 0;
          const coche = k.startsWith("v-") && k.slice(2) === vue;
          return (
            <button key={k} type="button" role={k.startsWith("v-") ? "menuitemradio" : "menuitem"} aria-checked={k.startsWith("v-") ? coche : undefined} tabIndex={-1} data-k={k} disabled={off} onClick={() => onPick(k)} aria-label={k === "filters" && n ? `${text} (${n})` : k.startsWith("v-") ? `Vue ${text}` : text}
              className={cx("flex min-h-[50px] w-full shrink-0 snap-end items-center gap-3.5 rounded-2xl px-4 text-left text-sm whitespace-nowrap hover:bg-[#F27D26] hover:text-zinc-950 focus-visible:bg-[#F27D26] focus-visible:text-zinc-950 focus-visible:outline-none data-[vise]:bg-[#F27D26] data-[vise]:text-zinc-950 disabled:pointer-events-none disabled:text-zinc-500 [@media(max-height:420px)]:min-h-11", coche && "font-semibold text-[#F27D26]")}>
              <I className="h-5 w-5 shrink-0" /><span className="flex-1">{text}</span>
              {coche && <Check aria-hidden="true" className="h-4 w-4" />}
              {n > 0 && <span aria-hidden="true" className="h-[18px] min-w-[18px] rounded-full bg-zinc-100 px-1 text-center text-xs font-bold leading-[18px] text-zinc-950">{n}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
