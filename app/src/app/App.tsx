import { ECRAN_TEL } from "../shared/ecran";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { Library as LibIcon, CalendarDays, ListChecks, BookMarked, Wrench, Menu, X, CircleHelp, LogOut, RefreshCw } from "lucide-react";
import { api, AUTH_EVENT, rearmerAuth, statutPlex, STATUT_PLEX_EVENT } from "../shared/api";
import { PAGE_NAMES } from "../shared/labels";
import { mode } from "../shared/mode";
import Synchronisation from "../features/autonome/Synchronisation";
import Login from "../features/auth/pages/Login";
import Installation from "../features/auth/pages/Installation";
import { ACTION_EVENT, DialogProvider, FILTERS_EVENT, PERIOD_EVENT, Modal, cx, loadLS, useAsync } from "../shared/ui";
import { useMedia } from "../shared/hooks";
import TabBar, { type TabKey } from "./TabBar";
import Activite from "./Activite";
import VersionMenu from "./VersionMenu";
import Library from "../features/library/pages/Library";
import Planning from "../features/planning/pages/Planning";
import Audit from "../features/audit/pages/Audit";
import Trackers from "../features/references/pages/Trackers";
import Tools from "../features/tools/pages/Tools";

/** Hauteur réelle de la fenêtre (PWA : 100dvh peut être calculé avant la stabilisation) : variable --psp-h, remise à jour à chaque changement. */
function suivreHauteur() {
  const maj = () => { const h = Math.round(window.innerHeight); if (h > 0) document.documentElement.style.setProperty("--psp-h", `${h}px`); };
  maj();
  window.addEventListener("resize", maj);
  window.addEventListener("orientationchange", maj);
  window.addEventListener("load", maj);
  window.addEventListener("pageshow", maj);
  [100, 400, 1200].forEach((t) => setTimeout(maj, t));
}
if (typeof window !== "undefined") suivreHauteur();

interface Page { id: string; label: string; desc: string; icon: ComponentType<{ className?: string }>; view: ComponentType }
const PAGES_PC: Page[] = [
  { id: "library", label: PAGE_NAMES.library, desc: "Vos séries suivies", icon: LibIcon, view: Library },
  { id: "agenda", label: PAGE_NAMES.agenda, desc: "Épisodes à venir", icon: CalendarDays, view: Planning },
  { id: "audit", label: PAGE_NAMES.audit, desc: "Épisodes manquants", icon: ListChecks, view: Audit },
  { id: "tools", label: PAGE_NAMES.tools, desc: "Connexion Plex, mise en route, pistes", icon: Wrench, view: Tools },
  { id: "trackers", label: PAGE_NAMES.trackers, desc: "Sites, API et bases d'identification", icon: BookMarked, view: Trackers },
];
// Version autonome : ni outils serveur ni sécurité (Outils), ni référentiels (clés d'API du serveur) ; une page Synchronisation les remplace.
// `mode` est fixé par l'entrée avant le chargement de ce fichier (main-autonome.tsx importe demarrage-autonome en premier).
const PAGES: Page[] = mode.autonome
  ? [...PAGES_PC.slice(0, 3), { id: "tools", label: PAGE_NAMES.synchro, desc: "Plex, bibliothèques suivies, actualisation", icon: RefreshCw, view: Synchronisation }]
  : PAGES_PC;


// ---------- Navigation en cube ----------
// Les pages sont les faces d'un cube : anneau horizontal Bibliothèque, Planning, Audit, Outils ;
// Référentiels au-dessus ; la face du dessous est vide (le geste vers le bas ne fait rien depuis l'anneau). Maj + flèche tourne le cube ; la même rotation sert pour le menu et la barre du bas.
type Dir = "left" | "right" | "up" | "down";
const RING = ["library", "agenda", "audit", "tools"];
const FACE: Record<string, [number, number]> = { library: [0, 0], agenda: [1, 0], audit: [2, 0], tools: [3, 0], trackers: [0, 1] };
const CUBE_MS = 450;
const dirOf = (from: string, to: string): Dir | null => {
  const a = FACE[from], b = FACE[to];
  if (!a || !b) return null;
  const dy = b[1] - a[1];
  if (dy) return dy > 0 ? "up" : "down";
  return b[0] - a[0] > 0 ? "right" : "left";
};
const ARROW_OWNERS = "select, [role=menu], [role=listbox], [role=radiogroup], [role=tablist], [role=slider], [data-defile-fleches]";
const motionOk = () => { try { return !window.matchMedia("(prefers-reduced-motion: reduce)").matches && !document.hidden && loadLS<boolean>("psp.cube", true) !== false; } catch { return true; } };
const SHORTCUTS: [string, string][] = [["M", "Ouvrir / fermer le menu"], ["Maj + flèches", "Tourner le cube (← → : pages ; ↑ : Référentiels, ↓ : retour)"], ["← →", `${PAGE_NAMES.agenda} (Semaine, Mois, Affiches) : période précédente / suivante`], ["↑ ↓", "Faire défiler la page"], ["1 à 9", "Aller directement à une page"], ["F", `Ouvrir / fermer le panneau de filtres (${PAGE_NAMES.library}, ${PAGE_NAMES.agenda}, ${PAGE_NAMES.audit})`], ["/", "Placer le curseur dans la recherche"], ["?", "Afficher cette aide"], ["Échap", "Fermer le menu, un panneau ou une fenêtre"]];
// Au lancement : le Planning, sauf si l'adresse porte déjà une page (lien ou rechargement).
// Ancienne adresse #plex : la connexion est maintenant dans Outils.
const canon = (h: string) => (h === "plex" ? "tools" : h);
const startPage = () => {
  const h = canon(location.hash.slice(1));
  if (PAGES.some((p) => p.id === h)) return h;
  // Version autonome, première ouverture : l'accueil (connexion à Plex) avant le planning vide.
  return mode.autonome && loadLS<boolean>("psp.autonome.vu", false) !== true ? "tools" : "agenda";
};

const TABS = ["library", "agenda", "audit", "tools"] as const;
const isTyping = (t: HTMLElement) => /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable;

/** Porte d'entrée : vérifie la session, affiche l'écran de connexion si besoin, puis l'application. */
export default function App() {
  const [etat, setEtat] = useState<"verif" | "login" | "installation" | "ok">("verif");
  const [required, setRequired] = useState(false);
  const [codeRequis, setCodeRequis] = useState(true);
  useEffect(() => {
    api.authStatus().then((s) => {
      if (s.installation) { setCodeRequis(s.codeRequired !== false); setEtat("installation"); return; }
      if (s.authenticated || !s.required) rearmerAuth(); setRequired(!!s.required); setEtat(s.required && !s.authenticated ? "login" : "ok");
    }).catch(() => setEtat("ok"));
    const h = () => setEtat((e) => (e === "installation" ? e : "login"));
    window.addEventListener(AUTH_EVENT, h);
    return () => window.removeEventListener(AUTH_EVENT, h);
  }, []);
  if (etat === "verif") return <div className="h-full bg-zinc-950" />;
  if (etat === "installation") return <Installation codeRequis={codeRequis} onDone={() => { rearmerAuth(); setRequired(true); setEtat("ok"); }} />;
  if (etat === "login") return <Login onDone={() => { rearmerAuth(); setEtat("ok"); }} />;
  return <Application required={required} onLogout={async () => { try { await api.logout(); } catch { /* session déjà fermée */ } setEtat("login"); }} />;
}

function Application({ required, onLogout }: { required: boolean; onLogout: () => void }) {
  const [page, setPage] = useState(startPage);
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const main = useRef<HTMLElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const hdr = useRef<HTMLElement>(null);
  const narrow = useMedia(ECRAN_TEL);
  const [hideBar, setHideBar] = useState(false);
  const lastY = useRef(0);
  const acc = useRef(0);
  const lockUntil = useRef(0);
  const hideRef = useRef(false);
  const barHiddenRef = useRef(false);
  const leavingHidden = useRef(false);
  const snapHdr = useRef(false); // l'en-tête était masqué : il revient d'un coup au début de la rotation, sans faire bouger la page quittée
  const afterNav = useRef<{ id: string; fn: () => void } | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  const [plexOff, setPlexOff] = useState(statutPlex.injoignable);
  useEffect(() => {
    const h = () => setPlexOff(statutPlex.injoignable);
    window.addEventListener(STATUT_PLEX_EVENT, h);
    return () => window.removeEventListener(STATUT_PLEX_EVENT, h);
  }, []);
  const [leaving, setLeaving] = useState<{ id: string; dir: Dir } | null>(null);
  const busy = useRef(false);
  const pending = useRef<{ id: string; dir?: Dir } | null>(null);
  const lastH = useRef("library");
  const curLayer = useRef<HTMLDivElement>(null);
  const oldLayer = useRef<HTMLDivElement>(null);

  // Recherche IA repliée (masquée) si le serveur ne l'a pas configurée
  const pages = PAGES;
  const current = pages.find((p) => p.id === page) ?? pages.find((p) => p.id === "agenda") ?? pages[0];
  const Current = current.view;

  const pageRef = useRef(page); pageRef.current = page;
  const openRef = useRef(open); openRef.current = open;
  const helpRef = useRef(help); helpRef.current = help;
  const navigate = (id: string, dir?: Dir) => {
    if (id === pageRef.current) return;
    if (busy.current) { pending.current = { id, dir }; return; }
    // La page d'arrivée commence avec ses bandeaux visibles ; la page quittée garde le sien tel quel pendant la rotation.
    leavingHidden.current = barHiddenRef.current;
    snapHdr.current = barHiddenRef.current;
    hideRef.current = false; acc.current = 0; lastY.current = 0; setHideBar(false);
    lockUntil.current = Date.now() + CUBE_MS + 500; // aucun effacement pendant la rotation
    const d = dir ?? dirOf(pageRef.current, id);
    if (d && motionOk()) { busy.current = true; setLeaving({ id: pageRef.current, dir: d }); }
    pageRef.current = id;
    setPage(id);
  };
  const navRef = useRef(navigate); navRef.current = navigate;
  const cubeArrow = (key: string) => {
    const cur = pageRef.current;
    if (RING.includes(cur)) lastH.current = cur;
    const base = RING.includes(lastH.current) ? lastH.current : "library";
    const i = RING.indexOf(base);
    let target: string | null = null, dir: Dir | null = null;
    if (key === "ArrowRight") { target = RING[(i + 1) % RING.length]; dir = "right"; }
    else if (key === "ArrowLeft") { target = RING[(i + RING.length - 1) % RING.length]; dir = "left"; }
    else if (key === "ArrowUp") { if (cur !== "trackers" && !mode.autonome) { target = "trackers"; dir = "up"; } }
    else if (key === "ArrowDown") { if (cur === "trackers") { target = base; dir = "down"; } }
    if (target && target !== cur) navRef.current(target, dir ?? undefined);
  };
  const cubeRef = useRef(cubeArrow); cubeRef.current = cubeArrow;

  // Rotation 3D entre l'ancienne et la nouvelle page (même technique que le cube de MentaCore)
  useLayoutEffect(() => {
    if (!leaving) return;
    const st = main.current, from = oldLayer.current, to = curLayer.current;
    let done = false, guard: ReturnType<typeof setTimeout> | undefined;
    let flat: HTMLElement[] = [];
    const props = ["backfaceVisibility", "transition", "zIndex", "transform"] as const;
    const end = () => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      st?.classList.remove("psp-cube-anim");
      for (const el of flat) el.style.removeProperty("top");
      for (const el of [from, to]) if (el) for (const k of props) el.style[k] = "";
      if (st) st.style.perspective = "";
      busy.current = false;
      setLeaving(null);
      const q = pending.current; pending.current = null;
      if (q) queueMicrotask(() => navRef.current(q.id, q.dir));
    };
    if (!st || !from || !to) { snapHdr.current = false; end(); return; }
    // L'en-tête réapparaît (sans glissade, voir `leaving` dans son style) : la page quittée défile d'autant, son contenu ne bouge pas à l'écran.
    if (snapHdr.current) { snapHdr.current = false; from.scrollTop += hdr.current?.offsetHeight ?? 57; }
    // Barres fixes remises à plat le temps de la rotation, à la même place à l'écran (voir index.css).
    flat = [...st.querySelectorAll<HTMLElement>(".sticky")];
    const avant = flat.map((el) => el.getBoundingClientRect().top);
    st.classList.add("psp-cube-anim");
    for (const el of flat) el.style.setProperty("top", "0px", "important");
    const ecarts = flat.map((el, i) => avant[i] - el.getBoundingClientRect().top);
    flat.forEach((el, i) => el.style.setProperty("top", `${ecarts[i]}px`, "important"));
    // La page d'arrivée peut se défiler elle-même pendant la rotation (Planning vers « aujourd'hui ») : son bandeau reste en haut.
    const y0 = to.scrollTop;
    const suivre = () => flat.forEach((el, i) => { if (el.classList.contains("psp-bandeau") && to.contains(el)) el.style.setProperty("top", `${ecarts[i] + to.scrollTop - y0}px`, "important"); });
    to.addEventListener("scroll", suivre, { passive: true });
    const horiz = leaving.dir === "left" || leaving.dir === "right";
    const d = (horiz ? st.clientWidth : st.clientHeight) / 2;
    const fn = horiz ? "rotateY" : "rotateX";
    const startTo = leaving.dir === "right" || leaving.dir === "up" ? 90 : -90;
    const T = (a: number) => `translateZ(${-d}px) ${fn}(${a}deg) translateZ(${d}px)`;
    st.style.perspective = "2400px";
    for (const el of [from, to]) Object.assign(el.style, { backfaceVisibility: "hidden", transition: "none", zIndex: "1" });
    from.style.transform = T(0);
    to.style.transform = T(startTo);
    void st.offsetWidth;
    const onEnd = (e: TransitionEvent) => { if (e.target === to && e.propertyName === "transform") end(); };
    to.addEventListener("transitionend", onEnd);
    guard = setTimeout(end, CUBE_MS + 400);
    // Deux images d'attente : la nouvelle page est dessinée avant que la rotation commence.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (done) return;
      for (const el of [from, to]) el.style.transition = `transform ${CUBE_MS / 1000}s cubic-bezier(.65,.05,.25,1)`;
      from.style.transform = T(-startTo);
      to.style.transform = T(0);
    }));
    return () => { to.removeEventListener("transitionend", onEnd); to.removeEventListener("scroll", suivre); };
  }, [leaving]);

  // Action du bandeau des onglets : exécutée une fois la page montée ET la rotation du cube finie.
  const showBandeau = () => { curLayer.current?.removeAttribute("data-bandeau-cache"); hideRef.current = false; barHiddenRef.current = false; setHide(false); };
  const doAction = (k: TabKey) => {
    if (k === "filters") { window.dispatchEvent(new Event(FILTERS_EVENT)); return; }
    if (k === "search") {
      // Le champ est en haut : le bandeau revient, et le focus est posé dans le geste de l'utilisateur (clavier d'Android).
      showBandeau();
      window.dispatchEvent(new CustomEvent(ACTION_EVENT, { detail: "search" }));
      [...(curLayer.current?.querySelectorAll<HTMLElement>("[data-search]") ?? [])].find((x) => x.offsetParent !== null)?.focus();
      return;
    }
    window.dispatchEvent(new CustomEvent(ACTION_EVENT, { detail: k }));
  };
  const runAction = (id: string, k: TabKey) => {
    if (pageRef.current === id && !busy.current) { doAction(k); return; }
    afterNav.current = { id, fn: () => doAction(k) };
    navigate(id);
  };
  useEffect(() => {
    const a = afterNav.current;
    if (!a || leaving) return;
    if (page === a.id) { afterNav.current = null; a.fn(); }
    else if (!pending.current && !busy.current) afterNav.current = null;
  }, [page, leaving]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (id: string) => { navigate(id); setOpen(false); btn.current?.focus(); };
  const close = () => { setOpen(false); btn.current?.focus(); };

  // M ouvre ou ferme le menu, 1 à 9 vont directement à une page (hors champ de saisie)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (/^Arrow(Up|Down|Left|Right)$/.test(e.key) && !e.altKey && !e.metaKey) {
        // Les flèches restent aux champs, listes et menus qui s'en servent (dont le bandeau des onglets, même ouvert sans focus).
        const t = e.target as HTMLElement;
        if (e.defaultPrevented || document.querySelector("[data-tabmenu]") || isTyping(t) || t.closest?.(ARROW_OWNERS) || openRef.current || helpRef.current || document.querySelector("[role=dialog][aria-modal=true]")) return;
        const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
        if (e.ctrlKey) return;
        if (!e.shiftKey) {
          // Sans Maj : période du Planning (← →) et défilement de la page (↑ ↓) ; jamais de rotation.
          if (vertical) {
            const layer = curLayer.current;
            if (layer && !layer.contains(t)) { e.preventDefault(); layer.scrollBy({ top: e.key === "ArrowDown" ? 80 : -80 }); }
          } else if (pageRef.current === "agenda") {
            const ev = new CustomEvent(PERIOD_EVENT, { cancelable: true, detail: e.key === "ArrowRight" ? 1 : -1 });
            if (!window.dispatchEvent(ev)) e.preventDefault();
          }
          return;
        }
        e.preventDefault(); if (!e.repeat) cubeRef.current(e.key); return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target as HTMLElement)) return;
      if (e.key === "m" || e.key === "M") setOpen((o) => !o);
      else if ((e.key === "f" || e.key === "F") && !document.querySelector("[role=dialog]")) { e.preventDefault(); window.dispatchEvent(new Event(FILTERS_EVENT)); }
      else if (e.key === "/") {
        const el = [...document.querySelectorAll<HTMLElement>("[data-search]")].find((x) => x.offsetParent !== null);
        if (el) { e.preventDefault(); el.focus(); }
      }
      else if (e.key === "?") setHelp((h) => !h);
      else if (/^[1-9]$/.test(e.key) && pages[Number(e.key) - 1]) go(pages[Number(e.key) - 1].id);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [pages.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = () => { const x = canon(location.hash.slice(1)); if (PAGES.some((p) => p.id === x)) navRef.current(x); };
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  useEffect(() => { location.hash = page; lastY.current = 0; acc.current = 0; hideRef.current = false; setHideBar(false); }, [page]);
  useEffect(() => { if (open) panel.current?.querySelector<HTMLElement>("[aria-current=page], button")?.focus(); }, [open]);
  // Échap ferme le menu même quand le focus n'est plus dedans (toucher ailleurs, barre du bas).
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=dialog][aria-modal=true]")) { e.stopPropagation(); close(); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // En-tête auto-masquable (téléphone) : verrou après chaque bascule et seuil cumulé de 40 px, pour éviter la boucle
  // « l'en-tête se cache -> la zone change de taille -> le défilement bouge -> l'en-tête réapparaît ».
  const setHide = (v: boolean) => { hideRef.current = v; lockUntil.current = Date.now() + 400; acc.current = 0; setHideBar(v); };
  const onScroll = (e: React.UIEvent<HTMLElement>) => {
    const y = e.currentTarget.scrollTop, d = y - lastY.current;
    lastY.current = y;
    // Défilement fait par la page elle-même (« aujourd'hui » du Planning) : il ne cache rien.
    if (e.currentTarget.dataset.auto !== undefined) { delete e.currentTarget.dataset.auto; acc.current = 0; return; }
    if (Date.now() < lockUntil.current) { acc.current = 0; return; }
    if (y < 40) { if (hideRef.current) setHide(false); acc.current = 0; return; }
    acc.current = (Math.sign(d) === Math.sign(acc.current) ? acc.current : 0) + d;
    if (acc.current > 40 && !hideRef.current) { if (!isTyping(document.activeElement as HTMLElement)) setHide(true); }
    else if (acc.current < -40 && hideRef.current) setHide(false);
  };
  const barHidden = narrow && hideBar && !open;
  barHiddenRef.current = barHidden;
  // Un champ du bandeau qui reçoit le focus le fait revenir.
  const onFocusMain = (e: React.FocusEvent<HTMLElement>) => { if (hideRef.current && (e.target as HTMLElement).closest?.(".psp-bandeau")) showBandeau(); };

  const onPanelKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); return; }
    if (e.key !== "Tab") return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <DialogProvider>
      <Activite />
      <div className="flex h-full flex-col">
        <header ref={hdr} style={{ marginTop: barHidden ? -(hdr.current?.offsetHeight ?? 57) : 0, transition: leaving ? "none" : undefined }} className="psp-hdr relative z-30 flex shrink-0 items-center gap-3 bg-zinc-950 px-3 py-2 transition-[margin-top] duration-200">
          <button ref={btn} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="menu-principal"
            aria-label={open ? "Fermer le menu" : "Ouvrir le menu"} title="Menu (M)"
            className={cx("flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", open ? "bg-[#F27D26]/15 text-[#F27D26]" : "bg-zinc-900 text-zinc-300", "tel:relative tel:after:absolute tel:after:-inset-0.5 tel:after:content-['']")}>
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <h1 key={current.id} className="psp-titre truncate text-sm font-bold text-[#F27D26] tel:min-w-0 tel:flex-1">{current.label}</h1>
          <span className="ml-auto flex shrink-0 items-center gap-2 text-xs font-bold tracking-wide text-zinc-300"><img src="/logo.svg" alt="" aria-hidden="true" className="h-6 w-6" />Sérialis</span>
          <button type="button" onClick={() => setHelp(true)} aria-label="Raccourcis clavier" title="Raccourcis clavier (?)"
            className="ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full tel:relative tel:after:absolute tel:after:-inset-0.5 tel:after:content-[''] tel:ml-0 text-zinc-400 transition-colors hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] sm:ml-0"><CircleHelp className="h-5 w-5" /></button>

          {open && <div className={cx("fixed inset-0 z-40", narrow ? "bg-black/70" : "bg-black/50 sm:bg-transparent")} onClick={close} aria-hidden="true" />}
          {open && (
            <nav id="menu-principal" ref={panel} aria-label="Menu principal" onKeyDown={onPanelKey}
              className={narrow
                ? "psp-sheet fixed inset-x-0 bottom-[var(--psp-bar)] z-50 flex max-h-[92dvh] w-full flex-col gap-1 overflow-y-auto overscroll-contain rounded-t-3xl bg-zinc-900 p-3 shadow-xl outline-none"
                : "fixed inset-y-0 left-0 z-50 flex w-[85%] max-w-[320px] flex-col gap-1 overflow-y-auto rounded-r-3xl bg-zinc-900 p-3 shadow-2xl shadow-black sm:rounded-3xl sm:absolute sm:inset-y-auto sm:left-3 sm:top-full sm:mt-1 sm:w-[320px] sm:max-w-none"}>
              {narrow && <div aria-hidden="true" className="mx-auto mb-1 h-1 w-10 shrink-0 rounded-full bg-zinc-700" />}
              <div className="mb-1 flex items-center justify-between px-2 text-sm font-bold text-[#F27D26] sm:hidden">Sérialis
                <button type="button" onClick={close} aria-label="Fermer le menu" className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-800/80 text-zinc-300 hover:text-[#F27D26]"><X className="h-5 w-5" /></button>
              </div>
              {/* Téléphone : les onglets de la barre du bas n'y sont pas répétés ; le numéro reste celui du raccourci clavier. */}
              {pages.map((p, i) => {
                if (narrow && TABS.some((id) => id === p.id)) return null;
                const active = p.id === current.id;
                return (
                  <button key={p.id} type="button" onClick={() => go(p.id)} aria-current={active ? "page" : undefined}
                    className={cx("flex min-h-[44px] items-center gap-3 rounded-2xl px-2 py-2 tel:min-h-[52px] text-left text-xs transition-colors hover:bg-zinc-800 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", active ? "bg-[#F27D26]/15 text-[#F27D26]" : "text-zinc-300")}>
                    <span className={cx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", active ? "bg-[#F27D26] text-zinc-950" : "bg-[#F27D26]/25 text-[#F27D26]")}>{i + 1}</span>
                    <span className="min-w-0 flex-1"><span className="flex items-center gap-2 whitespace-nowrap font-semibold"><p.icon className="h-4 w-4" />{p.label}</span><span className="block truncate text-xs text-zinc-400">{p.desc}</span></span>
                  </button>
                );
              })}
              {required && (
                <>
                  <div className="my-1 border-t border-zinc-800/60" aria-hidden="true" />
                  <button type="button" onClick={() => { setOpen(false); onLogout(); }}
                    className="flex min-h-[44px] items-center gap-3 rounded-2xl px-2 py-2 tel:min-h-[52px] text-left text-xs text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">
                    <LogOut className="h-4 w-4" aria-hidden="true" />Se déconnecter
                  </button>
                </>
              )}
              <VersionMenu />
            </nav>
          )}
        </header>
        {!online && <div role="status" className="shrink-0 border-b border-amber-900/60 bg-amber-950/60 px-3 py-1.5 text-center text-xs text-amber-300">Vous êtes hors ligne : les données affichées peuvent être anciennes.</div>}
        {mode.autonome && online && plexOff && <div role="status" className="shrink-0 border-b border-amber-900/60 bg-amber-950/60 px-3 py-1.5 text-center text-xs text-amber-300">Hors de la maison : dates seulement. Plex ne répond pas.</div>}
        {help && (
          <Modal title="Raccourcis clavier" onClose={() => setHelp(false)}>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-xs">
              {SHORTCUTS.map(([k, d]) => <div key={k} className="contents"><dt><kbd className="rounded-lg bg-zinc-800 px-1.5 py-0.5 font-bold text-[#F27D26]">{k}</kbd></dt><dd className="text-[13px] text-zinc-300">{d}</dd></div>)}
            </dl>
            <p className="mt-3 text-xs text-zinc-400">Les raccourcis sont inactifs pendant la saisie dans un champ.</p>
          </Modal>
        )}
        <main ref={main} onFocus={onFocusMain} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          {/* Une couche par page, repérée par son nom : la page quittée garde son contenu et son défilement (elle n'est pas reconstruite). */}
          {(leaving && leaving.id !== current.id ? [leaving.id, current.id] : [current.id]).map((id) => {
            const View = (PAGES.find((x) => x.id === id) ?? PAGES[0]).view, active = id === current.id;
            return (
              <div key={id} ref={active ? curLayer : oldLayer} onScroll={active ? onScroll : undefined} aria-hidden={active ? undefined : true} inert={!active} data-bandeau-cache={(active ? barHidden : leavingHidden.current) ? "" : undefined}
                className={cx("absolute inset-0 overflow-auto bg-zinc-950 [overflow-anchor:none]", !active && "pointer-events-none")}><div className="p-4 sm:p-6"><View /></div></div>
            );
          })}
        </main>
        <TabBar tabs={TABS.flatMap((id) => { const p = pages.find((x) => x.id === id); return p ? [{ id, label: p.label, icon: p.icon }] : []; })} current={current.id}
          plusActive={!TABS.some((id) => id === current.id)} plusOpen={open} onGo={(id) => { setOpen(false); navigate(id); }} onPlus={() => setOpen((o) => !o)} onChoose={(id, k) => { setOpen(false); runAction(id, k); }} />
      </div>
    </DialogProvider>
  );
}
