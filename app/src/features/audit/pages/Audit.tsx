import { ECRAN_TEL } from "../../../shared/ecran";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Play, RotateCw, Search, SlidersHorizontal, ArrowUpDown, FilterX, X } from "lucide-react";
import { api, type AuditShow, type IdentKind, type Identification, type Show } from "../../../shared/api";
import { Button, Empty, ErrorBox, FILTERS_EVENT, Input, usePublishBadge, useTabAction, Loading, MoreMenu, Info, ProgressBar, Select, errText, loadLS, saveLS, useAsync, useDialog, usePlexConn, useProgress } from "../../../shared/ui";
import { mode as modeApp } from "../../../shared/mode";
import { PAGE_NAMES, dbDate, plural, texteAmi, whenLabel } from "../../../shared/labels";
import { IdentPane, identFilterCount, type IdentFilter } from "../../identification/IdentPane";
import { AuditDash, dashRows, type DashSort, type IssueKey } from "../AuditDash";
import { SeriesHost, LinkModal } from "../../series/SeriesHost";
import { Group } from "../../library/LibraryParts";
import { useMedia } from "../../../shared/hooks";
import { AF_KEY, ASORTS, AuditDetail, AuditPanel, AuditRow, CODECS, NO_AF, OPT, afActive, afCount, applyAF, normAF, optionCounts, toARows, type ACounts, type AF, type ARow } from "../AuditParts";

const COLS_KEY = "psp.audit.columns";
const PREF_KEY = "psp.audit.prefs";
const PAGE = 120;
const COLLATEUR_FR = new Intl.Collator("fr");
const tb = "tel:min-h-11 tel:min-w-11 justify-center";

const NID_KEY = "psp.audit.nIdent";

import { ASuivre } from "../ASuivre";
const NOMS_VUE = { dash: "Bilan", suivi: "À suivre", episodes: "Épisodes", ident: "Identification" } as const;

export default function Audit() {
  const { srv } = usePlexConn();
  const { notify } = useDialog();
  const last = useAsync(api.auditLast);
  const lib = useAsync(api.library);
  const ident = useAsync<Identification>(async () => { const r = await api.identification(); if (!r || !Array.isArray(r.items) || !r.counts) throw new Error("Identification indisponible"); return r; });
  const [mode, setMode] = useState<"dash" | "suivi" | "episodes" | "ident">(() => { const w = loadLS<boolean>("psp.audit.ident", false); saveLS("psp.audit.ident", null); return w === true ? "ident" : loadLS<unknown>("psp.audit.open", null) ? "episodes" : "dash"; });
  const [dashSort, setDashSort] = useState<DashSort>("near");
  const [issue, setIssue] = useState<IssueKey | null>(null);
  const [ik, setIk] = useState<IdentFilter>("all");
  const [isec, setIsec] = useState("");
  const [iq, setIq] = useState("");
  const diq = useDeferredValue(iq);
  const [linkId, setLinkId] = useState<number | null>(null);
  const [sheetId, setSheetId] = useState<number | null>(null);
  // Pendant le chargement, l'onglet garde le dernier nombre connu : les onglets ne changent pas de largeur à l'arrivée des données.
  const nIdent = ident.data?.items.length ?? (ident.loading ? Number(loadLS<unknown>(NID_KEY, 0)) || 0 : 0);
  useEffect(() => { if (ident.data) saveLS(NID_KEY, ident.data.items.length); else if (ident.error) saveLS(NID_KEY, null); }, [ident.data, ident.error]);
  // Téléphone : les 4 vues se choisissent dans le menu de l'onglet Audit (actions « v-… ») ; la vue en cours y est cochée.
  useTabAction((a) => { if (a.startsWith("v-")) { const v = a.slice(2); if (v === "dash" || v === "suivi" || v === "episodes" || v === "ident") setMode(v); } });
  useEffect(() => { saveLS("psp.audit.vue", mode); }, [mode]);
  const identOn = mode === "ident", dashOn = mode === "dash";
  const tabs: ["dash" | "suivi" | "episodes" | "ident", string, number][] = [["dash", "Tableau de bord", 0], ["suivi", "À suivre", 0], ["episodes", "Épisodes", 0], ...(nIdent > 0 || mode === "ident" ? [["ident", "Identification", nIdent] as ["ident", string, number]] : [])];
  const [results, setResults] = useState<AuditShow[] | null>(null);
  const [running, setRunning] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cols, setColsState] = useState<string[]>(() => { const c = loadLS<unknown>(COLS_KEY, null); return Array.isArray(c) ? c.filter((x) => typeof x === "string") : (typeof matchMedia === "function" && matchMedia("(max-width: 699px)").matches ? ["alang", "subs"] : ["quality", "audio", "alang", "subs"]); });
  const setCols = useCallback((c: string[]) => { setColsState(c); saveLS(COLS_KEY, c); }, []);
  const [f, setF] = useState<AF>(() => normAF(loadLS<unknown>(AF_KEY, {})));
  const [sort, setSort] = useState<string>(() => { const p = loadLS<{ sort?: string }>(PREF_KEY, {}); return ASORTS.some(([k]) => k === p.sort) ? p.sort! : "audit"; });
  const [panel, setPanel] = useState<boolean>(() => loadLS<{ panel?: boolean }>(PREF_KEY, {}).panel !== false);
  const savePref = (p: { sort?: string; panel?: boolean }) => saveLS(PREF_KEY, { sort, panel, ...p });
  const set = useCallback((p: Partial<AF>) => setF((x) => { const n = { ...x, ...p }; saveLS(AF_KEY, n); return n; }), []);
  const toggle = useCallback((k: "codecs" | "source" | "section", v: string) => setF((x) => { const n = { ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }; saveLS(AF_KEY, n); return n; }), []);
  const [qInput, setQInput] = useState(f.q);
  useEffect(() => { const t = setTimeout(() => set({ q: qInput }), 150); return () => clearTimeout(t); }, [qInput, set]);
  const narrow = useMedia(ECRAN_TEL);
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useEffect(() => { if (!narrow) setDrawer(false); }, [narrow]);
  const [limit, setLimit] = useState(PAGE);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const bars = useProgress(running, (k) => k.startsWith("audit"));

  const list = results ?? last.data?.data ?? [];
  const meta = useMemo(() => new Map<number, Show>((lib.data ?? []).map((s) => [s.id, s])), [lib.data]);
  // Séries d'amis : « chez X » seulement si plus d'un serveur est suivi.
  const rows = useMemo(() => {
    const r = toARows(list, meta);
    const plusieurs = new Set(r.map((x) => x.src)).size > 1;
    return plusieurs ? r.map((x) => (meta.get(x.s.id)?.partage ? { ...x, chez: texteAmi(x.src) } : x)) : r;
  }, [list, meta]);
  // Bilan : tout compte par défaut ; le filtre « Serveur » le restreint (les autres filtres ne le touchent pas).
  const rowsBilan = useMemo(() => (f.source.length ? rows.filter((r) => f.source.includes(r.src)) : rows), [rows, f.source]);
  const nPartagees = useMemo(() => rowsBilan.filter((r) => meta.get(r.s.id)?.partage).length, [rowsBilan, meta]);
  const df = useDeferredValue(f);
  useEffect(() => { setLimit(PAGE); }, [df, sort]);

  const shown = useMemo(() => {
    const l = applyAF(rows, df);
    if (sort === "az") return [...l].sort((a, b) => COLLATEUR_FR.compare(a.s.title, b.s.title));
    if (sort === "missing") return [...l].sort((a, b) => b.missing - a.missing);
    if (sort === "progress") return [...l].sort((a, b) => (a.aired ? a.down / a.aired : 1) - (b.aired ? b.down / b.aired : 1));
    return l;
  }, [rows, df, sort]);

  const counts = useMemo<ACounts>(() => {
    const c = (k: Parameters<typeof optionCounts>[2], vals: string[]) => optionCounts(rows, df, k, OPT[k], vals);
    const names = (key: "src" | "sec", k: "source" | "section"): [string, number][] => {
      const all = [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort(COLLATEUR_FR.compare);
      const m = c(k, all);
      return all.map((v) => [v, m[v]]);
    };
    return {
      ep: c("ep", ["all", "missing", "complete"]), aud: c("aud", ["", "yes", "no", "unk"]), sub: c("sub", ["", "yes", "no", "unk"]), res: c("res", ["", "hi", "lo"]),
      codecs: c("codecs", CODECS.map(([k]) => k)), source: names("src", "source"), section: names("sec", "section"),
      unread: rows.reduce((n, r) => n + r.unread, 0),
    };
  }, [rows, df]);

  const run = async (force: boolean) => {
    setRunning(true); setErr(null);
    try {
      const r = await api.audit({ ...(srv ?? {}), force });
      if (alive.current) { setResults(r); notify(`Audit terminé : ${plural(r.length, "série")}`); }
    } catch (e) { if (alive.current) setErr(errText(e)); } finally { if (alive.current) setRunning(false); }
  };
  const reaudit = async (s: AuditShow) => {
    try {
      const r = await api.auditShow(s.id, srv ?? undefined);
      setResults((cur) => (cur ?? last.data?.data ?? []).map((x) => (x.id === s.id ? r : x)));
      notify("Série re-auditée");
    } catch (e) { notify(errText(e), "err"); }
  };

  const chips: { label: string; off: () => void }[] = [];
  if (f.ep !== "all") chips.push({ label: f.ep === "missing" ? "Avec manquants" : "Complets", off: () => set({ ep: "all" }) });
  if (f.aud) chips.push({ label: `Audio français : ${f.aud === "yes" ? "présent" : f.aud === "unk" ? "langue inconnue" : "absent"}`, off: () => set({ aud: "" }) });
  if (f.sub) chips.push({ label: `Sous-titres français : ${f.sub === "yes" ? "présents" : f.sub === "unk" ? "langue inconnue" : "absents"}`, off: () => set({ sub: "" }) });
  if (f.res) chips.push({ label: f.res === "hi" ? "1080 et plus" : "Moins de 1080", off: () => set({ res: "" }) });
  for (const c of f.codecs) chips.push({ label: CODECS.find(([k]) => k === c)![1], off: () => toggle("codecs", c) });
  for (const v of f.source) chips.push({ label: v, off: () => toggle("source", v) });
  for (const v of f.section) chips.push({ label: v, off: () => toggle("section", v) });
  if (f.q.trim()) chips.push({ label: `« ${f.q.trim()} »`, off: () => { setQInput(""); set({ q: "" }); } });
  const reset = () => { setF(NO_AF); setQInput(""); saveLS(AF_KEY, null); };
  const nAct = afCount(f);
  usePublishBadge("audit", identOn ? identFilterCount(ik, isec) : nAct, identOn ? !!iq.trim() : !!qInput.trim());
  const showPanel = narrow ? drawer : panel;
  const panelBtn = () => (narrow ? setDrawer(true) : (setPanel(!panel), savePref({ panel: !panel })));
  // Depuis le tableau de bord, « Filtres » passe à la liste des épisodes et ouvre son panneau.
  const toEpisodes = () => { setMode("episodes"); if (narrow) setDrawer(true); else { setPanel(true); savePref({ panel: true }); } };
  const panelRef = useRef(panelBtn);
  panelRef.current = dashOn ? () => toEpisodes() : identOn ? () => { document.getElementById("ident-filters")?.querySelector("button")?.focus(); } : panelBtn;
  useEffect(() => { const h = () => panelRef.current(); window.addEventListener(FILTERS_EVENT, h); return () => window.removeEventListener(FILTERS_EVENT, h); }, []);
  // Arrivée depuis « Audit de cette série » : recherche préremplie, puis ouverture du détail si la série est dans les résultats
  const [want, setWant] = useState<{ id: number; title: string } | null>(() => {
    const w = loadLS<{ id?: unknown; title?: unknown } | null>("psp.audit.open", null);
    saveLS("psp.audit.open", null);
    return w && typeof w.id === "number" && typeof w.title === "string" ? { id: w.id, title: w.title } : null;
  });
  useEffect(() => {
    if (!want) return;
    setQInput(want.title); setF({ ...NO_AF, q: want.title }); saveLS(AF_KEY, { ...NO_AF, q: want.title });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!want || last.loading || (!results && !last.data && !last.error)) return;
    setWant(null);
    if (list.some((x) => x.id === want.id)) { setSel(want.id); return; }
    // Série pas encore auditée (ex. série d'ami) : « Analyser » lance réellement l'analyse de cette série, puis l'affiche.
    setRunning(true);
    api.auditShow(want.id, srv ?? undefined).then((r) => {
      if (!alive.current || !r) return;
      setResults((cur) => { const l = cur ?? last.data?.data ?? []; return l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...l, r]; });
      setSel(want.id); notify("Série analysée");
    }).catch((e) => { if (alive.current) notify(errText(e), "err"); }).finally(() => { if (alive.current) setRunning(false); });
  }, [want, last.loading, last.data, last.error, results, list]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur: ARow | undefined = sel === null ? undefined : rows.find((r) => r.s.id === sel);
  const visible = shown.slice(0, limit);
  // Plusieurs séries ont changé (« Relier automatiquement », contrôle des animés) : relire les résultats d'audit.
  const refreshAll = () => { ident.reload(); lib.reload(); setResults(null); last.reload(); };
  // Une liaison ou une mise à jour change les épisodes d'une série : la relire, sans relancer l'audit.
  const refreshShow = async (id: number) => {
    ident.reload(); lib.reload();
    try { const r = await api.auditOne(id); if (r) setResults((cur) => { const l = cur ?? last.data?.data ?? []; return l.some((x) => x.id === id) ? l.map((x) => (x.id === id ? r : x)) : r.seasons.length ? [...l, r] : l; }); } catch { /* affichage inchangé */ }
  };
  const dashList = useMemo(() => dashRows(rowsBilan, issue, dashSort), [rowsBilan, issue, dashSort]);
  const navList = dashOn ? dashList : shown;
  const pos = sel === null ? -1 : navList.findIndex((r) => r.s.id === sel);
  const nav = pos < 0 ? undefined : { pos: pos + 1, total: navList.length, onPrev: pos > 0 ? () => setSel(navList[pos - 1].s.id) : null, onNext: pos < navList.length - 1 ? () => setSel(navList[pos + 1].s.id) : null };

  const sortPick = (
    <label className="relative flex items-center">
      <ArrowUpDown className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-zinc-500 tel:left-3.5" />
      <Select aria-label="Trier" value={sort} onChange={(e) => { setSort(e.target.value); savePref({ sort: e.target.value }); }} className="pl-7 tel:pl-9 tel:min-h-11 tel:w-full rounded-full border-transparent bg-zinc-900">
        {ASORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
    </label>
  );

  return (
    <>
      <div className="sticky top-0 z-20 psp-bandeau -mx-4 -mt-4 mb-2 border-zinc-800 bg-zinc-950/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:-mt-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          {!identOn && <Button onClick={dashOn ? toEpisodes : panelBtn} aria-pressed={dashOn ? undefined : narrow ? drawer : panel} aria-label={`Filtres${nAct ? ` (${nAct})` : ""}`} className={`${tb} tel:rounded-full tel:border-transparent tel:bg-zinc-900 tel:px-4`}><SlidersHorizontal className="h-3.5 w-3.5" /><span>Filtres{nAct ? ` (${nAct})` : ""}</span></Button>}
          <div className="relative min-w-0 tel:flex-1 tel:basis-0 pc:max-w-xs pc:flex-1 pc:basis-48">
            <Search className="pointer-events-none absolute left-2.5 tel:left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <Input data-search aria-label="Rechercher une série" placeholder={narrow ? "Rechercher…" : "Rechercher une série… ( / )"} value={identOn ? iq : qInput} onChange={(e) => { if (identOn) { setIq(e.target.value); return; } setQInput(e.target.value); if (dashOn && e.target.value) setMode("episodes"); }} className="pl-8 tel:min-h-11 tel:pl-9 rounded-full border-transparent bg-zinc-900" />
          </div>
          {!narrow && mode === "episodes" && sortPick}
          {!narrow && !identOn && <Button variant="primary" onClick={() => run(false)} disabled={running} className="ml-auto"><Play className="h-3.5 w-3.5" /><span>Lancer l'audit</span></Button>}
          {!identOn && <MoreMenu label="Plus d'actions" className="[&>button]:rounded-full [&>button]:border-transparent [&>button]:bg-zinc-900" items={[
            ...(narrow ? [{ label: "Lancer l'audit", icon: <Play className="h-3.5 w-3.5" />, disabled: running, onSelect: () => run(false) }] : []),
            { label: "Forcer l'audit complet", info: "Ignore les résultats déjà connus et recontrôle toutes les séries. Plus long : à utiliser si les résultats semblent faux.", icon: <RotateCw className="h-3.5 w-3.5" />, disabled: running, onSelect: () => run(true) },
            ...(narrow ? [{ label: "Réinitialiser les filtres", icon: <FilterX className="h-3.5 w-3.5" />, disabled: !afActive(f), onSelect: reset }] : []),
          ]} />}
          {!narrow && mode === "episodes" && afActive(f) && <Button onClick={reset} aria-label="Réinitialiser les filtres" title="Réinitialiser les filtres"><FilterX className="h-3.5 w-3.5" /></Button>}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {narrow ? <h2 className="text-base font-bold text-zinc-100">Audit · {NOMS_VUE[mode]}</h2> : <div role="tablist" aria-label="Volet de l'audit" className="inline-flex max-w-full rounded-full bg-zinc-900 p-1 tel:flex tel:w-full"
          onKeyDown={(e) => {
            if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.shiftKey) return;
            e.preventDefault();
            const i = tabs.findIndex(([k]) => k === mode), m = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length][0];
            setMode(m); document.getElementById(`audit-tab-${m}`)?.focus();
          }}>
          {tabs.map(([k, l, n]) => (
            <button key={k} id={`audit-tab-${k}`} type="button" role="tab" aria-selected={mode === k} tabIndex={mode === k ? 0 : -1} onClick={() => setMode(k)} aria-label={n ? `${l} (${n})` : l}
              className={`inline-flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] tel:min-h-11 tel:flex-auto tel:px-1.5 tel:text-xs ${mode === k ? "bg-[#F27D26] font-semibold text-zinc-950" : "text-zinc-300 hover:text-[#F27D26]"}`}><span className="truncate">{narrow && k === "dash" ? "Bilan" : l}</span>{n ? <span className={`rounded-full px-1.5 text-xs font-bold tabular-nums ${mode === k ? "bg-zinc-950/15" : "bg-zinc-800 text-zinc-200"}`}>{n}</span> : null}</button>
          ))}
        </div>}
      </div>
      {dashOn && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-x-1.5 px-1 text-xs leading-5 text-zinc-400">
            {!results && ((last.loading && !last.data) || (lib.loading && !lib.data)) ? <span role="status">Chargement du dernier audit…</span> : <span>{rowsBilan.length} série{rowsBilan.length > 1 ? "s" : ""} contrôlée{rowsBilan.length > 1 ? "s" : ""}{nPartagees ? `, dont ${nPartagees} de serveurs partagés` : ""}</span>}
            {counts.source.length > 1 && <Select aria-label="Serveur" value={f.source.length === 1 ? f.source[0] : ""} onChange={(e) => set({ source: e.target.value ? [e.target.value] : [] })} className="min-w-0 rounded-full border-transparent bg-zinc-900 text-xs">
              <option value="">Tous les serveurs</option>{counts.source.map(([v]) => <option key={v} value={v}>{v}</option>)}
            </Select>}
            {last.data?.updated_at && !results && <span><span className="tel:hidden">· </span>Dernier audit : {whenLabel(dbDate(last.data.updated_at))}</span>}
          </div>
          {bars.map(([k, s]) => <div key={k} className="mb-3"><ProgressBar value={s.current} max={s.total} label={s.label} /></div>)}
          {running && !bars.length && <Loading label="Audit en cours…" />}
          {err && <ErrorBox error={err} />}
          {last.loading && !results && !last.data ? <Loading /> : last.error && !results ? <ErrorBox error={last.error} retry={last.reload} />
            : !rows.length ? <Empty>Aucun résultat d'audit.<br />Lancez l'audit pour remplir le tableau de bord.<Button variant="primary" onClick={() => run(false)} disabled={running} className={tb}><Play className="h-3.5 w-3.5" />Lancer l'audit</Button></Empty>
            : <AuditDash rows={rowsBilan} ident={ident.data} list={dashList} issue={issue} setIssue={setIssue} sort={dashSort} setSort={setDashSort} onOpen={setSel} canAct={!!lib.data} onLink={setLinkId} onSheet={setSheetId} onDone={refreshAll}
                onFilter={(p) => { const n = { ...NO_AF, ...p }; setF(n); setQInput(""); saveLS(AF_KEY, n); setMode("episodes"); }}
                onIdent={(k) => { setIk(k); setIsec(""); setIq(""); setMode("ident"); }} />}
        </>
      )}
      {mode === "suivi" && <ASuivre lib={lib.data ?? null} onSheet={setSheetId} />}
      {identOn && (
        <IdentPane data={ident.data} error={ident.error} loading={ident.loading} reload={ident.reload} q={diq} kind={ik} setKind={setIk} section={isec} setSection={setIsec}
          canAct={!!lib.data} onLink={setLinkId} onSheet={setSheetId} onDone={refreshAll} meta={meta} onLinked={refreshShow} />
      )}
      {linkId !== null && meta.get(linkId) && <LinkModal show={meta.get(linkId)!} onClose={() => setLinkId(null)} onDone={() => { const id = linkId; setLinkId(null); refreshShow(id); }} />}
      {sheetId !== null && meta.get(sheetId) && <SeriesHost key={sheetId} show={meta.get(sheetId)!} onClose={() => setSheetId(null)}
        onPatch={(id, p) => lib.setData((l) => (l ? l.map((x) => (x.id === id ? { ...x, ...p } : x)) : l))}
        onReload={() => refreshShow(sheetId)} onRemoved={() => { ident.reload(); lib.reload(); }} />}

      {mode === "episodes" && <>
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
        {chips.map((c, i) => (
          <button key={i} type="button" onClick={c.off} aria-label={`Retirer le filtre ${c.label}`} className="inline-flex min-h-6 items-center gap-1 rounded-full bg-[#F27D26]/15 px-2.5 py-0.5 text-[#F27D26] hover:bg-[#F27D26]/25 tel:min-h-11 tel:px-3.5">{c.label}<X className="h-3 w-3" /></button>
        ))}
        <span aria-live="polite" role="status" className="ml-1">{shown.length} série{shown.length > 1 ? "s" : ""} sur {rows.length}</span>
        {last.data?.updated_at && !results && <span className="pc:ml-2 tel:ml-1"><span className="tel:hidden">· </span>Dernier audit : {whenLabel(dbDate(last.data.updated_at))}</span>}
        {!srv && <Info sujet="Serveur utilisé par l'audit" className="ml-1">Aucun serveur n'est connecté (voir « {modeApp.autonome ? PAGE_NAMES.synchro : PAGE_NAMES.tools} »{modeApp.autonome ? "" : ", étape « Se connecter à Plex »"}) : chaque série est contrôlée sur le serveur enregistré avec elle.</Info>}
      </div>

      {bars.map(([k, s]) => <div key={k} className="mb-3"><ProgressBar value={s.current} max={s.total} label={s.label} /></div>)}
      {running && !bars.length && <Loading label="Audit en cours…" />}
      {err && <ErrorBox error={err} />}

      <div className="flex items-start gap-4">
        {showPanel && <AuditPanel nRes={shown.length} f={f} counts={counts} set={set} toggle={toggle} onClose={closeDrawer} onReset={reset} drawer={narrow} extra={narrow ? <Group title="Tri">{sortPick}</Group> : undefined} />}
        <div className="min-w-0 flex-1">
          {last.loading && !results && !last.data && <Loading />}
          {last.error && !results && <ErrorBox error={last.error} retry={last.reload} />}
          {!last.loading && !running && !last.error && !shown.length && (
            rows.length
              ? <Empty>Aucune série ne correspond.<Button onClick={reset} className={tb}><FilterX className="h-3.5 w-3.5" />Réinitialiser les filtres</Button></Empty>
              : <Empty>Aucun résultat d'audit.<br />Lancez l'audit pour comparer vos épisodes avec le tracker.</Empty>
          )}
          <ul className="space-y-2">
            {visible.map((r) => <AuditRow key={r.s.id} r={r} onOpen={setSel} />)}
          </ul>
          {shown.length > limit && <div className="mt-4 flex justify-center"><Button variant="quiet" onClick={() => setLimit((l) => l + PAGE)} className={tb}>Afficher plus ({shown.length - limit} restantes)</Button></div>}
        </div>
      </div>
      </>}
      {!identOn && cur && <AuditDetail key={cur.s.id} r={cur} cols={cols} setCols={setCols} onClose={() => setSel(null)} onReaudit={() => reaudit(cur.s)} onLinked={refreshShow} nav={nav} />}
    </>
  );
}
