import { ECRAN_TEL } from "../../../shared/ecran";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, Plus, LogIn, RefreshCw, FilterX, LayoutGrid, List, SlidersHorizontal, ArrowUpDown, X } from "lucide-react";
import { api, autonome, type Show, type SearchHit } from "../../../shared/api";
import { mode } from "../../../shared/mode";
import { Button, Empty, ErrorBox, FILTERS_EVENT, Info, usePublishBadge, useTabAction, Input, Loading, Modal, MoreMenu, Select, errText, goPage, loadLS, saveLS, useAsync, useDialog, usePlexConn } from "../../../shared/ui";
import { STATUS_ORDER, statusLabel } from "../../../shared/labels";
import { SeriesHost } from "../../series/SeriesHost";
import { RefreshModal } from "../../plex/SyncPanel";
import { AddFromPlexPanel } from "../../plex/AddFromPlex";
import { FACET_KEY, FilterPanel, Group, ListRow, MULTI, NO_FACETS, PRESENCE, PosterCard, SORTS, VUES, useColonnesAffiches, applyFacets, activeCount, isActive, normalizeFacets, toRows, valuesOf, type Counts, type Facets, type Multi, type Row, type Vue } from "../LibraryParts";
import { useMedia } from "../../../shared/hooks";

const PREF_KEY = "psp.library.prefs";
const PAGE = 120;
const COLLATEUR_FR = new Intl.Collator("fr");
/** Bibliothèque (PC et téléphone) : boutons et champs en pilule, sans cadre, comme dans l'Audit. */
const champ = "rounded-full border-transparent bg-zinc-900";
const tb = "tel:min-h-11 tel:min-w-11 justify-center";

export default function Library() {
  const { data, setData, error, loading, reload } = useAsync(api.library);
  const { confirm, notify } = useDialog();
  const { srv } = usePlexConn();
  const [f, setF] = useState<Facets>(() => normalizeFacets(loadLS<unknown>(FACET_KEY, {})));
  const [prefs, setPrefs] = useState<{ sort: string; view: "grid" | "list"; panel: boolean }>(() => ({ sort: "added", view: "grid", panel: true, ...loadLS<object>(PREF_KEY, {}) }));
  const setPref = (p: Partial<typeof prefs>) => setPrefs((x) => { const n = { ...x, ...p }; saveLS(PREF_KEY, n); return n; });
  const set = useCallback((p: Partial<Facets>) => setF((x) => { const n = { ...x, ...p }; saveLS(FACET_KEY, n); return n; }), []);
  const [qInput, setQInput] = useState(f.q);
  useEffect(() => { const t = setTimeout(() => set({ q: qInput }), 150); return () => clearTimeout(t); }, [qInput, set]);
  const narrow = useMedia(ECRAN_TEL);
  const colonnes = useColonnesAffiches(narrow);
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useEffect(() => { if (!narrow) setDrawer(false); }, [narrow]);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(() => { const w = loadLS<boolean>("psp.library.addplex", false); saveLS("psp.library.addplex", null); return w === true; });
  const [addedAny, setAddedAny] = useState(false);
  const closeAdding = () => { setAdding(false); if (addedAny) { setAddedAny(false); reload(); } };
  const [sel, setSel] = useState<Show | null>(null);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    if (!data) return;
    const k = loadLS<string | null>("psp.library.open", null);
    if (!k) return;
    saveLS("psp.library.open", null);
    const ami = /^ami:(\d+)$/.exec(k); // série d'ami : clé « ami:<id de série> »
    const s = ami ? data.find((x) => x.partage && x.id === Number(ami[1])) : data.find((x) => !x.partage && x.rating_key === k);
    if (s) setSel(s);
  }, [data]);

  const rows = useMemo(() => toRows(data ?? []), [data]);
  const df = useDeferredValue(f);
  useEffect(() => { setLimit(PAGE); }, [df, prefs.sort]);

  /** Tri fait une seule fois par jeu de données / ordre : la frappe ne fait que filtrer (le filtre garde l'ordre). */
  const triees = useMemo(() => {
    if (prefs.sort === "az") return [...rows].sort((a, b) => COLLATEUR_FR.compare(a.s.title, b.s.title));
    if (prefs.sort === "za") return [...rows].sort((a, b) => COLLATEUR_FR.compare(b.s.title, a.s.title));
    if (prefs.sort === "year") return [...rows].sort((a, b) => (b.s.year ?? 0) - (a.s.year ?? 0));
    if (prefs.sort === "missing") return [...rows].sort((a, b) => b.miss - a.miss);
    return rows;
  }, [rows, prefs.sort]);
  const shown = useMemo(() => {
    const l = applyFacets(triees, df);
    return df.vue === "recent" ? l.slice(0, 20) : l;
  }, [triees, df]);

  const toutes = useMemo(() => {
    const t = {} as Record<Multi, string[]>;
    for (const k of MULTI) { const all = new Set<string>(); for (const r of rows) for (const v of valuesOf(r, k)) all.add(v); t[k] = [...all]; }
    return t;
  }, [rows]);
  const counts = useMemo<Counts>(() => {
    const opts = {} as Counts["opts"];
    for (const k of MULTI) {
      const m = new Map<string, number>();
      for (const r of applyFacets(rows, df, k)) for (const v of valuesOf(r, k)) m.set(v, (m.get(v) ?? 0) + 1);
      let keys = [...toutes[k]];
      if (k === "status") keys.sort((a, b) => STATUS_ORDER.indexOf(a) - STATUS_ORDER.indexOf(b));
      else if (k === "presence") keys = PRESENCE.map(([v]) => v);
      else keys.sort(COLLATEUR_FR.compare);
      opts[k] = keys.map((v) => [v, k === "presence" ? PRESENCE.find(([p]) => p === v)![1] : v, m.get(v) ?? 0] as [string, string, number]);
    }
    const base = applyFacets(rows, df, "vue");
    return { opts, amis: rows.some((r) => !!r.s.partage), kinds: { all: base.length, favorites: base.filter((r) => !!r.s.favorite).length, recent: Math.min(20, base.length), unlinked: base.filter((r) => !r.linked).length, missing: base.filter((r) => r.miss > 0).length } as Record<Vue, number> };
  }, [rows, df, toutes]);

  const toggle = useCallback((k: Multi, v: string) => setF((x) => {
    const n = { ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] };
    saveLS(FACET_KEY, n); return n;
  }), []);
  const setVue = useCallback((v: Vue) => set({ vue: v }), [set]);
  const resetFilters = () => { setF(NO_FACETS); setQInput(""); saveLS(FACET_KEY, null); };
  const active = isActive(f);
  const nAct = activeCount(f);

  const patch = (id: number, p: Partial<Show>) => setData((d) => d && d.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const guard = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) notify(ok); } catch (e) { notify(errText(e), "err"); }
  };
  const open = useCallback((s: Show) => setSel(s), []);
  /** Version autonome : « Actualiser » lance la synchronisation locale (barre de chargement partagée). */
  const actualiserAutonome = () => guard(async () => {
    const r = await autonome.actualiser({ force: true });
    if (r.statut === "a_choisir") throw new Error("Choisissez d'abord les bibliothèques à suivre (page Synchronisation)");
    if (r.statut === "non_connecte") throw new Error("Connectez-vous d'abord à Plex (page Synchronisation)");
  }, "Synchronisation terminée");
  const sync = useCallback((s: Show) => { guard(async () => { await api.syncShow(s.rating_key); reload(); }, "Série mise à jour"); }, [reload]); // eslint-disable-line react-hooks/exhaustive-deps


  const chips: { label: string; off: () => void }[] = [];
  if (f.vue !== "all") chips.push({ label: VUES.find(([k]) => k === f.vue)![1], off: () => set({ vue: "all" }) });
  for (const k of MULTI) for (const v of f[k]) chips.push({ label: k === "presence" ? PRESENCE.find(([p]) => p === v)?.[1] ?? v : v, off: () => toggle(k, v) });
  if (f.q.trim()) chips.push({ label: `« ${f.q.trim()} »`, off: () => { setQInput(""); set({ q: "" }); } });

  const showPanel = narrow ? drawer : prefs.panel;
  const panelBtn = () => (narrow ? setDrawer(true) : setPref({ panel: !prefs.panel }));
  const panelRef = useRef(panelBtn);
  panelRef.current = panelBtn;
  useEffect(() => { const h = () => panelRef.current(); window.addEventListener(FILTERS_EVENT, h); return () => window.removeEventListener(FILTERS_EVENT, h); }, []);
  usePublishBadge("library", nAct, !!qInput.trim());
  useTabAction((a) => { if (a === "refresh") setRefreshing(true); else if (a === "reset") resetFilters(); else if (a === "view") setPref({ view: prefs.view === "list" ? "grid" : "list" }); else if (a === "sort") setSorting(true); });
  const [sorting, setSorting] = useState(false);
  const visible = shown.slice(0, limit);
  const plusieurs = useMemo(() => new Set(rows.map((r) => r.s.source_name || "")).size > 1, [rows]);
  const List_ = prefs.view === "grid" ? PosterCard : ListRow;

  const sortPick = (
    <label className="relative flex items-center">
      <ArrowUpDown className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-zinc-400" />
      <Select aria-label="Trier" value={prefs.sort} onChange={(e) => setPref({ sort: e.target.value })} className={`pl-8 ${champ} tel:min-h-11 tel:w-full tel:pl-9`}>
        {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
    </label>
  );
  const viewPick = (
    <div className="inline-flex rounded-full bg-zinc-900 p-0.5 tel:flex tel:w-full tel:p-1" role="group" aria-label="Type d'affichage">
      <Button aria-pressed={prefs.view === "grid"} aria-label="Vue grille" variant={prefs.view === "grid" ? "primary" : "ghost"} onClick={() => setPref({ view: "grid" })} className={`${tb} rounded-full border-transparent tel:flex-1`}><LayoutGrid className="h-3.5 w-3.5" /></Button>
      <Button aria-pressed={prefs.view === "list"} aria-label="Vue liste" variant={prefs.view === "list" ? "primary" : "ghost"} onClick={() => setPref({ view: "list" })} className={`${tb} rounded-full border-transparent tel:flex-1`}><List className="h-3.5 w-3.5" /></Button>
    </div>
  );
  const drawerExtra = (
    <Group title="Affichage"><div className="space-y-2">{sortPick}{viewPick}</div></Group>
  );

  return (
    <>
      <div className="sticky top-0 z-20 psp-bandeau -mx-4 -mt-4 mb-2 border-zinc-800 bg-zinc-950/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:-mt-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="quiet" onClick={panelBtn} aria-pressed={narrow ? drawer : prefs.panel} aria-label={`Filtres${nAct ? ` (${nAct})` : ""}`} className={`${tb} tel:bg-zinc-900`}>
            <SlidersHorizontal className="h-3.5 w-3.5" /><span>Filtres{nAct ? ` (${nAct})` : ""}</span>
          </Button>
          <div className="relative min-w-0 tel:flex-1 tel:basis-0 pc:max-w-sm pc:flex-1 pc:basis-48">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 tel:left-3.5" />
            <Input data-search aria-label="Rechercher une série" placeholder={narrow ? "Rechercher…" : "Rechercher une série…  ( / )"} value={qInput} onChange={(e) => setQInput(e.target.value)} className={`pl-8 ${champ} tel:min-h-11 tel:pl-9`} />
          </div>
          {!narrow && sortPick}
          {!narrow && viewPick}
          {!narrow && <span className="ml-auto inline-flex items-center gap-2">{!mode.autonome && <Button variant="quiet" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" /><span>Ajouter depuis Plex</span></Button>}<Button variant="quiet" onClick={() => (mode.autonome ? actualiserAutonome() : setRefreshing(true))} aria-label="Actualiser depuis Plex"><RefreshCw className="h-3.5 w-3.5" /><span>Actualiser</span></Button><Info sujet="Actualiser">Compare votre bibliothèque avec Plex et ajoute les nouvelles séries.</Info></span>}
          {!narrow && active && <Button variant="ghost" className="rounded-full" onClick={resetFilters} aria-label="Réinitialiser les filtres" title="Réinitialiser les filtres"><FilterX className="h-3.5 w-3.5" /><span>Réinitialiser les filtres</span></Button>}
          {narrow && !mode.autonome && <Button variant="quiet" onClick={() => setAdding(true)} aria-label="Ajouter depuis Plex" title="Ajouter depuis Plex" className={`${tb} w-11 shrink-0 justify-center px-0`}><Plus className="h-4 w-4" /></Button>}
          {narrow && <MoreMenu label="Plus d'actions" items={[
            { label: "Actualiser depuis Plex", icon: <RefreshCw className="h-3.5 w-3.5" />, onSelect: () => setRefreshing(true) },
            { label: "Réinitialiser les filtres", icon: <FilterX className="h-3.5 w-3.5" />, disabled: !active, onSelect: resetFilters },
          ]} />}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
        {chips.map((c, i) => (
          <button key={i} type="button" onClick={c.off} aria-label={`Retirer le filtre ${c.label}`} className="inline-flex min-h-6 items-center gap-1 rounded-full bg-[#F27D26]/15 px-2.5 py-0.5 text-[#F27D26] hover:bg-[#F27D26]/25 tel:min-h-11 tel:px-3.5">{c.label}<X className="h-3 w-3" /></button>
        ))}
        <span aria-live="polite" role="status" className="ml-1">{shown.length} série{shown.length > 1 ? "s" : ""} sur {f.source.length ? data?.length ?? 0 : data?.filter((s) => !s.partage).length ?? 0}{data?.some((s) => s.partage) ? (f.source.length ? ", serveurs partagés compris" : " de votre serveur") : ""}</span>
        {f.vue === "unlinked" && <button type="button" onClick={() => { saveLS("psp.audit.ident", true); goPage("audit"); }} className="ml-2 inline-flex min-h-6 items-center font-semibold text-[#F27D26] hover:underline tel:min-h-11">Identifier dans l'Audit</button>}
      </div>

      <div className="flex items-start gap-4">
        {showPanel && <FilterPanel nRes={shown.length} f={f} counts={counts} toggle={toggle} setVue={setVue} onClose={closeDrawer} onReset={resetFilters} drawer={narrow} extra={narrow ? drawerExtra : undefined} />}
        <div className="min-w-0 flex-1">
          {loading && !data && <Loading />}
          {error && <ErrorBox error={error} retry={reload} />}
          {!loading && !error && !shown.length && (
            <Empty>{data?.length ? "Aucune série ne correspond au filtre." : <>Votre bibliothèque est vide.<br />{srv ? "Ajoutez des séries depuis votre serveur Plex." : "Connectez-vous à Plex pour ajouter vos séries."}<div className="mt-3 flex flex-wrap justify-center gap-2">{srv ? (!mode.autonome && <Button variant="primary" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" />Ajouter depuis Plex</Button>) : <Button variant="primary" onClick={() => goPage("tools")}><LogIn className="h-3.5 w-3.5" />Se connecter</Button>}</div></>}</Empty>
          )}
          <ul style={prefs.view === "grid" && colonnes ? { gridTemplateColumns: `repeat(${colonnes}, minmax(0, 1fr))` } : undefined} className={prefs.view === "grid" ? "grid gap-3 pc:grid-cols-6 min-[1200px]:grid-cols-8 min-[1500px]:grid-cols-9" : "space-y-2"}>
            {visible.map((r: Row) => <List_ key={r.s.id} r={r} onOpen={open} onSync={sync} chez={plusieurs} />)}
          </ul>
          {shown.length > limit && (
            <div className="mt-4 flex justify-center"><Button variant="quiet" onClick={() => setLimit((l) => l + PAGE)} className={tb}>Afficher plus ({shown.length - limit} restantes)</Button></div>
          )}
        </div>
      </div>
      {sel && (
        <SeriesHost key={sel.id} show={sel} onClose={() => setSel(null)} onPatch={patch} onReload={reload}
          onRemoved={(id) => setData((d) => d && d.filter((x) => x.id !== id))} />
      )}
      {sorting && (
        <Modal title="Trier la bibliothèque" onClose={() => setSorting(false)} form>
          <ul className="space-y-1.5">
            {SORTS.map(([v, l]) => (
              <li key={v}><button type="button" aria-pressed={prefs.sort === v} onClick={() => { setPref({ sort: v }); setSorting(false); }}
                className={`flex min-h-12 w-full items-center justify-between rounded-2xl px-4 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] ${prefs.sort === v ? "bg-[#F27D26]/15 font-semibold text-[#F27D26]" : "bg-zinc-950/60 text-zinc-100"}`}>{l}{prefs.sort === v && <Check aria-hidden="true" className="h-4 w-4" />}</button></li>
            ))}
          </ul>
        </Modal>
      )}
      {adding && <AddFromPlexPanel srv={srv} onClose={closeAdding} onAdded={() => setAddedAny(true)} />}
      {refreshing && <RefreshModal srv={srv} onClose={() => setRefreshing(false)} onDone={reload} onAdd={() => setAdding(true)} />}
    </>
  );
}

