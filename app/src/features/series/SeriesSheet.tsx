import { lienSur } from "../../shared/lien-sur";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Star, CalendarClock, Captions, ChevronDown, ChevronRight, ExternalLink, Film, Layers, Link2, ListChecks, MapPin, MonitorPlay, Play, RefreshCw, Server, Tag, Trash2, Volume2, X } from "lucide-react";
import { api, type AgendaItem, type AuditShow, type Show } from "../../shared/api";
import { Button, Disclosure, Info, Input, Select, cx, usePlexConn } from "../../shared/ui";
import { Card, Donut, Legend, StackBar, audioState, resNum, subState } from "../audit/AuditParts";
import { STATUS_DOT } from "../library/LibraryParts";
import { TrailerButton } from "../watch/Trailer";
import { mode } from "../../shared/mode";
import { WatchPanel } from "../watch/WatchPanel";
import { SeasonBubbles, SeasonLegend } from "./Seasons";
import { statusLabel, texteAmi } from "../../shared/labels";

const SOURCES: [string, string][] = [["", "Par défaut"], ["tvmaze", "TVMaze"], ["betaseries", "BetaSeries"], ["anilist", "AniList"]];

// ---------- Données de la fiche (audit de la série lu en base ; planning gardé 30 s) ----------
let agendaCache: { t: number; p: Promise<AgendaItem[]> } | null = null;
const fresh = <T,>(c: { t: number; p: Promise<T> } | null) => !!c && Date.now() - c.t < 30000;
const loadAgenda = () => { if (!fresh(agendaCache)) agendaCache = { t: Date.now(), p: api.agenda().catch((e) => { agendaCache = null; throw e; }) }; return agendaCache!.p; };

type Load<T> = { state: "loading" } | { state: "ready"; data: T } | { state: "none" };

function useSheetData(show: Show) {
  const [audit, setAudit] = useState<Load<AuditShow>>({ state: "loading" });
  const [next, setNext] = useState<Load<AgendaItem>>({ state: "loading" });
  useEffect(() => {
    let alive = true;
    setAudit({ state: "loading" }); setNext({ state: "loading" });
    api.auditOne(show.id).then((a) => { if (alive) setAudit(a && (a.seasons?.length || a.plexOnlySeasons?.length) ? { state: "ready", data: a } : { state: "none" }); }).catch(() => alive && setAudit({ state: "none" }));
    loadAgenda().then((l) => {
      const t0 = new Date(); t0.setHours(0, 0, 0, 0);
      const c = l.filter((x) => x.ratingKey === show.rating_key).map((x) => ({ x, d: dateOf(x) })).filter((y) => y.d && y.d >= t0).sort((a, b) => a.d!.getTime() - b.d!.getTime());
      if (alive) setNext(c.length ? { state: "ready", data: c[0].x } : { state: "none" });
    }).catch(() => alive && setNext({ state: "none" }));
    return () => { alive = false; };
  }, [show.id, show.rating_key]);
  return { audit, next };
}

function dateOf(x: AgendaItem): Date | null {
  const d = x.airdate ? new Date(`${x.airdate.slice(0, 10)}T00:00:00`) : x.airstamp ? new Date(x.airstamp) : null;
  return d && !isNaN(d.getTime()) ? d : null;
}
function relDate(d: Date) {
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const n = Math.round((new Date(d).setHours(0, 0, 0, 0) - t0.getTime()) / 86400000);
  const abs = d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const rel = n === 0 ? "Aujourd'hui" : n === 1 ? "Demain" : n < 31 ? `Dans ${n} jours` : abs.replace(/^\S+ /, "");
  return { rel, abs };
}
const pad = (n?: number) => String(n ?? 0).padStart(2, "0");

// ---------- Petits blocs ----------
const Skel = ({ className }: { className?: string }) => <div aria-hidden="true" className={cx("rounded bg-zinc-800 motion-safe:animate-pulse", className)} />;

function Synopsis({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => { const el = ref.current; if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1); }, [text, open]);
  return (
    <section aria-label="Résumé">
      <p ref={ref} className={cx("text-sm leading-relaxed text-zinc-300", !open && "line-clamp-4 min-[700px]:line-clamp-5")}>{text}</p>
      {(long || open) && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-[#F27D26] hover:underline max-[699px]:min-h-11">
          {open ? "Réduire" : "Lire la suite"}<ChevronDown className={cx("h-3.5 w-3.5 transition-transform duration-150", open && "rotate-180")} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

const Pill = ({ children, className }: { children: React.ReactNode; className?: string }) =>
  <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs", className ?? "bg-zinc-800/80 text-zinc-200", "border-transparent")}>{children}</span>;

function verdict(st: { yes: number; unk: number; no: number }, n: number) {
  if (n === 0) return { t: "—", c: "text-zinc-400" };
  if (st.yes === n) return { t: "Oui", c: "text-green-400" };
  if (st.yes > 0) return { t: "En partie", c: "text-amber-400" };
  if (st.unk > 0) return { t: "Inconnu", c: "text-amber-400" };
  return { t: "Non", c: "text-red-400" };
}

type Part = "eps" | "next" | "seasons" | "qual" | "lang";
function Glance({ show, audit, next, onAnalyze, onLink, linked, only }: { show: Show; audit: Load<AuditShow>; next: Load<AgendaItem>; onAnalyze: () => void; onLink: () => void; linked: boolean; only?: Part[] }) {
  const has = (k: Part) => !only || only.includes(k);
  const loading = audit.state === "loading";
  const eps = audit.state === "ready" ? audit.data.seasons.flatMap((x) => x.episodes) : [];
  const none = audit.state === "none" || (audit.state === "ready" && eps.length === 0);
  const unid = audit.state === "ready" && eps.length === 0 && !linked;
  const present = eps.filter((e) => e.isDownloaded);
  const down = present.length, aired = eps.filter((e) => e.isAired).length, miss = Math.max(aired - eps.filter((e) => e.isAired && e.isDownloaded).length, 0);
  const future = eps.length - aired;
  const freq = new Map<string, number>();
  for (const e of present) if (e.quality) freq.set(e.quality, (freq.get(e.quality) ?? 0) + 1);
  const qual = [...freq.entries()].sort((a, b) => resNum(b[0]) - resNum(a[0]));
  const dom = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const aSt = { yes: 0, unk: 0, no: 0 }, sSt = { yes: 0, unk: 0, no: 0 };
  for (const e of present) { aSt[audioState(e)]++; sSt[subState(e)]++; }
  const av = verdict(aSt, present.length), sv = verdict(sSt, present.length);
  const pending = <p className="text-xs text-zinc-400">Disponible après l'analyse.</p>;
  const sk = <div className="space-y-2"><Skel className="h-6 w-2/3" /><Skel className="h-2 w-full" /></div>;
  const nd = next.state === "ready" ? dateOf(next.data) : null;
  const rel = nd ? relDate(nd) : null;
  return (
    <section aria-label="D'un coup d'œil" aria-busy={loading} className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2">
      {has("eps") && <Card title="Mes épisodes" icon={Layers}>
        {loading ? <div className="flex items-center gap-3"><Skel className="h-[72px] w-[72px] rounded-full" /><div className="flex-1 space-y-2"><Skel className="h-4 w-3/4" /><Skel className="h-3 w-1/2" /></div></div>
          : unid ? (
            <div>
              <p className="text-sm font-semibold text-zinc-200">Pas encore identifiée</p>
              <p className="mt-0.5 text-xs text-zinc-400">Le site de dates ne connaît pas encore cette série : reliez-la pour suivre vos épisodes.</p>
              <Button variant="primary" onClick={onLink} className="mt-2"><Link2 className="h-3.5 w-3.5" />Relier</Button>
            </div>
          ) : none ? (
            <div>
              <p className="text-sm font-semibold text-zinc-200">Pas encore analysée</p>
              <p className="mt-0.5 text-xs text-zinc-400">Lancez l'analyse pour savoir ce qu'il vous manque.</p>
              <Button variant="primary" onClick={onAnalyze} className="mt-2"><ListChecks className="h-3.5 w-3.5" />Analyser<span className="max-[699px]:sr-only"> cette série</span></Button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <Donut present={down} missing={miss} future={Math.max(future, 0)} />
              <div className="min-w-0 flex-1">
                <p className={cx("text-sm font-bold", miss ? "text-[#F27D26]" : "text-green-400")}>{miss === 0 ? "Tout est là !" : `Il manque ${miss} épisode${miss > 1 ? "s" : ""}`}</p>
                <ul className="mt-1 space-y-0.5 text-xs">
                  <Legend color="bg-[#F27D26]" label="Présents" n={down} />
                  <Legend color="bg-red-500" label="Manquants" n={miss} strong={miss > 0} />
                  {future > 0 && <Legend color="bg-zinc-600" label="À venir" n={future} />}
                </ul>
              </div>
            </div>
          )}
      </Card>}
      {has("next") && <Card title="Prochaine sortie" icon={CalendarClock} info="Le prochain épisode annoncé pour cette série, avec sa date.">
        {next.state === "loading" ? <div className="space-y-2"><Skel className="h-6 w-1/2" /><Skel className="h-3 w-3/4" /></div>
          : next.state === "none" || !rel ? <><p className="text-sm font-semibold text-zinc-300">Aucune sortie annoncée</p><p className="mt-0.5 text-xs text-zinc-400">On vous la montrera dès qu'une date sera connue.</p></>
          : <>
            <p className="text-lg font-bold text-zinc-100 first-letter:uppercase">{rel.rel}</p>
            <p className="text-xs text-zinc-400 first-letter:uppercase">{rel.abs}{next.data.isPrevisional ? " (date estimée)" : ""}</p>
            <p className="mt-1 truncate text-xs text-zinc-300" title={next.data.episodeTitle}><span className="font-semibold text-[#F27D26]">S{pad(next.data.season)}E{pad(next.data.number)}</span>{next.data.episodeTitle ? ` · ${next.data.episodeTitle}` : ""}</p>
            {!next.data.isDownloaded && !mode.autonome && <div className="mt-2"><TrailerButton showId={show.id} title={show.title} season={next.data.season} /></div>}
          </>}
      </Card>}
      {has("seasons") && audit.state !== "none" && (
        <div className="min-[460px]:col-span-2">
          <Card title="Saisons" icon={Layers} info={<SeasonLegend />}>
            {audit.state === "loading" ? <div className="flex gap-1.5">{[0, 1, 2].map((i) => <Skel key={i} className="h-11 w-11 rounded-full" />)}</div> : <SeasonBubbles audit={audit.data} />}
          </Card>
        </div>
      )}
      {has("qual") && <Card title="Qualité" icon={MonitorPlay}>
        {loading ? sk : none ? pending : qual.length ? (<>
          <div className="text-lg font-bold text-zinc-100">{dom ? (isNaN(Number(dom)) ? dom : `${dom}p`) : "—"}<span className="ml-1.5 text-xs font-normal text-zinc-400">le plus courant</span></div>
          <StackBar parts={qual.map(([q, n], i) => ({ label: isNaN(Number(q)) ? q : `${q}p`, n, cls: ["bg-[#F27D26]", "bg-amber-400", "bg-zinc-400", "bg-zinc-600"][Math.min(i, 3)] }))} />
        </>) : <p className="text-xs text-zinc-400">Aucun fichier pour l'instant.</p>}
      </Card>}
      {has("lang") && <Card title="Langues" icon={Volume2} info="Si vos épisodes ont une piste audio ou des sous-titres en français.">
        {loading ? sk : none ? pending : (
          <ul className="space-y-2 text-xs">
            <li className="flex items-center gap-2"><Volume2 className="h-4 w-4 text-zinc-500" aria-hidden="true" /><span className="text-zinc-400">Audio français</span><span className={cx("ml-auto text-sm font-bold", av.c)}>{av.t}</span></li>
            <li className="flex items-center gap-2"><Captions className="h-4 w-4 text-zinc-500" aria-hidden="true" /><span className="text-zinc-400">Sous-titres français</span><span className={cx("ml-auto text-sm font-bold", sv.c)}>{sv.t}</span></li>
          </ul>
        )}
      </Card>}
    </section>
  );
}

// ---------- Détail qualité et langues (onglet PC) ----------
function QualLangDetail({ audit }: { audit: Load<AuditShow> }) {
  if (audit.state === "loading") return <div className="space-y-2"><Skel className="h-24 w-full" /><Skel className="h-24 w-full" /></div>;
  const eps = audit.state === "ready" ? audit.data.seasons.flatMap((x) => x.episodes).filter((e) => e.isDownloaded) : [];
  if (!eps.length) return <p className="text-sm text-zinc-400">Disponible après l'analyse : aucun fichier connu pour l'instant.</p>;
  const freq = new Map<string, number>();
  for (const e of eps) freq.set(e.quality || "Inconnue", (freq.get(e.quality || "Inconnue") ?? 0) + 1);
  const qual = [...freq.entries()].sort((a, b) => resNum(b[0]) - resNum(a[0]));
  const aSt = { yes: 0, unk: 0, no: 0 }, sSt = { yes: 0, unk: 0, no: 0 };
  for (const e of eps) { aSt[audioState(e)]++; sSt[subState(e)]++; }
  const lang = (t: string, st: typeof aSt, icon: typeof Volume2) => (
    <Card title={t} icon={icon}><ul className="space-y-0.5 text-xs"><Legend color="bg-green-500" label="Oui" n={st.yes} /><Legend color="bg-amber-400" label="Inconnu" n={st.unk} /><Legend color="bg-red-500" label="Non" n={st.no} strong={st.no > 0} /></ul></Card>
  );
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="col-span-2"><Card title="Qualité des fichiers" icon={MonitorPlay}>
        <ul className="space-y-0.5 text-xs">{qual.map(([q, n], i) => <Legend key={q} color={["bg-[#F27D26]", "bg-amber-400", "bg-zinc-400", "bg-zinc-600"][Math.min(i, 3)]} label={isNaN(Number(q)) ? q : `${q}p`} n={n} />)}</ul>
        <StackBar parts={qual.map(([q, n], i) => ({ label: isNaN(Number(q)) ? q : `${q}p`, n, cls: ["bg-[#F27D26]", "bg-amber-400", "bg-zinc-400", "bg-zinc-600"][Math.min(i, 3)] }))} />
      </Card></div>
      {lang("Audio français", aSt, Volume2)}
      {lang("Sous-titres français", sSt, Captions)}
    </div>
  );
}

// ---------- Ordinateur : fiche en un écran, onglets à droite ----------
const PC_Q = "(min-width: 900px)";
const useIsPc = () => useSyncExternalStore((cb) => { const m = window.matchMedia(PC_Q); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); }, () => window.matchMedia(PC_Q).matches, () => false);
const TABS = [["desc", "Description"], ["apercu", "Aperçu"], ["saisons", "Saisons"], ["ql", "Qualité et langues"], ["reglages", "Réglages"]] as const;

function PcTabs({ panels }: { panels: Record<(typeof TABS)[number][0], React.ReactNode> }) {
  const [cur, setCur] = useState<(typeof TABS)[number][0]>("desc");
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((t) => t[0] === cur);
    const j = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (j < 0) return;
    e.preventDefault(); setCur(TABS[j][0]); refs.current[TABS[j][0]]?.focus();
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div role="tablist" aria-label="Rubriques de la série" onKeyDown={onKey} className="mb-3 flex shrink-0 flex-wrap items-center gap-1 pr-12 text-sm">
        {TABS.map(([id, label], i) => (
          <span key={id} className="flex items-center gap-1">
            {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-zinc-600" aria-hidden="true" />}
            <button type="button" role="tab" id={`tab-${id}`} ref={(el) => { refs.current[id] = el; }} aria-selected={cur === id} aria-controls={`panel-${id}`} tabIndex={cur === id ? 0 : -1} onClick={() => setCur(id)}
              className={cx("min-h-10 rounded-full px-3 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", cur === id ? "bg-[#F27D26] text-zinc-950" : "text-zinc-300 hover:text-[#F27D26]")}>{label}</button>
          </span>
        ))}
      </div>
      {TABS.map(([id]) => (
        <div key={id} role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={cur !== id} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl pr-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">{cur === id && panels[id]}</div>
      ))}
    </div>
  );
}

// ---------- La fiche ----------
export interface SheetProps {
  show: Show;
  onClose: () => void;
  onChange: (p: Partial<Show>) => void;
  onFavorite: (v: boolean) => void;
  onSaveAgent: (v: string | null) => void;
  onSaveUrl: (u: string | null) => void;
  onSync: () => Promise<void>;
  onAnalyze: () => void;
  onLink: () => void;
  onRemove: () => void;
}

export function SeriesSheetBody({ show: s, onClose, onFavorite, onSaveAgent, onSaveUrl, onSync, onAnalyze, onLink, onRemove }: SheetProps) {
  const { audit, next } = useSheetData(s);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(s.streaming_url || "");
  const st = statusLabel(s.status);
  const cats = s.categories ?? [];
  const place = [s.section_title, s.source_name].filter(Boolean).join(" · ");
  const [lecteur, setLecteur] = useState(false);
  const { srv } = usePlexConn();
  const dansPlex = !!srv && !s.removed_at;
  const watch = s.streaming_url && /^https?:\/\//.test(s.streaming_url) ? s.streaming_url : null;
  const sync = async () => { setBusy(true); try { await onSync(); } finally { setBusy(false); } };
  const pc = useIsPc();
  const big = "max-[699px]:flex-1 min-h-10 px-4 text-sm justify-center whitespace-nowrap max-[699px]:px-3";
  const actions = (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Actions principales">
      {dansPlex && !mode.autonome && <Button variant="primary" onClick={() => setLecteur(true)} className={cx(big, "max-[699px]:basis-full")}><MonitorPlay className="h-4 w-4" />Regarder</Button>}
      {lecteur && <WatchPanel show={s} onClose={() => setLecteur(false)} />}
      {lienSur(watch) && <a href={lienSur(watch)} target="_blank" rel="noopener noreferrer" className={cx("inline-flex items-center gap-1.5 border font-semibold transition-colors tel:min-h-11 rounded-full border-transparent bg-[#F27D26]/15 text-[#F27D26] hover:bg-[#F27D26]/25", big)}><Play className="h-4 w-4" aria-hidden="true" />Lien</a>}
      <Button onClick={onAnalyze} className={big}><ListChecks className="h-4 w-4" />Analyser<span className="max-[699px]:sr-only"> cette série</span></Button>
      <Button onClick={sync} disabled={busy} className={big}><RefreshCw className={cx("h-4 w-4", busy && "motion-safe:animate-spin")} />{busy ? "Mise à jour…" : "Mettre à jour"}</Button>
    {(s.tvmaze_id || s.betaseries_id || s.anilist_id) && (
      <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs max-[699px]:basis-full min-[700px]:ml-auto">
        {s.tvmaze_id ? <a className="inline-flex min-h-8 items-center gap-1 text-zinc-400 hover:text-[#F27D26] max-[699px]:min-h-11" target="_blank" rel="noopener noreferrer" href={`https://www.tvmaze.com/shows/${s.tvmaze_id}`}>Voir sur TVMaze<ExternalLink className="h-3 w-3" aria-hidden="true" /></a> : null}
        {s.betaseries_id ? <a className="inline-flex min-h-8 items-center gap-1 text-zinc-400 hover:text-[#F27D26] max-[699px]:min-h-11" target="_blank" rel="noopener noreferrer" href={`https://www.betaseries.com/serie/${s.betaseries_id}`}>Voir sur BetaSeries<ExternalLink className="h-3 w-3" aria-hidden="true" /></a> : null}
        {s.anilist_id ? <a className="inline-flex min-h-8 items-center gap-1 text-zinc-400 hover:text-[#F27D26] max-[699px]:min-h-11" target="_blank" rel="noopener noreferrer" href={`https://anilist.co/anime/${s.anilist_id}`}>Voir sur AniList<ExternalLink className="h-3 w-3" aria-hidden="true" /></a> : null}
      </span>
    )}
    </div>
  );
  const reglages = (
          <div className="space-y-4">
            <div className="block">
              <span className="mb-1 flex items-center gap-1.5 text-zinc-400">Source des dates préférée<Info sujet="Source des dates préférée">Le site utilisé pour connaître les dates de sortie : TVMaze par défaut, BetaSeries si vous avez une clé, AniList pour les animés reliés à AniList.</Info></span>
              <Select aria-label="Source des dates préférée" value={s.preferred_agent || ""} onChange={(e) => onSaveAgent(e.target.value || null)} className="w-full min-[700px]:w-64">
                {SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </div>
            <div className="block">
              <span className="mb-1 flex items-center gap-1.5 text-zinc-400">Lien pour regarder<Info sujet="Lien pour regarder">L'adresse de la plateforme où vous regardez cette série. Le bouton « Lien » l'ouvre.</Info></span>
              <div className="flex gap-2"><Input className="min-w-0" aria-label="Lien pour regarder" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /><Button onClick={() => onSaveUrl(url.trim() || null)}>Enregistrer</Button></div>
            </div>
            <div>
              <span className="mb-1 flex items-center gap-1.5 text-zinc-400">Liens avec les sites de dates<Info sujet="Relier à TVMaze ou BetaSeries">À utiliser si une série n'a pas de dates de sortie parce que le site ne l'a pas reconnue : vous choisissez la bonne fiche vous-même.</Info></span>
              <p className="mb-2 text-zinc-400">{s.tvmaze_id ? "Reliée à TVMaze." : "Pas encore reliée à TVMaze."} {s.betaseries_id ? "Reliée à BetaSeries." : "Pas encore reliée à BetaSeries."} {s.anilist_id ? "Reliée à AniList." : ""}</p>
              <Button onClick={onLink}><Link2 className="h-3.5 w-3.5" />Relier à un référentiel</Button>
            </div>
          </div>
  );
  const sensible = (
    <div>
          <p className="mb-3 text-zinc-400">La série est retirée de votre bibliothèque. Vos fichiers dans Plex ne sont pas touchés.</p>
          <Button variant="danger" onClick={onRemove}><Trash2 className="h-3.5 w-3.5" />Retirer de ma bibliothèque</Button>
    </div>
  );
  if (pc) {
    return (
      <>
      <div className="sticky top-0 z-10 -mt-4 h-0">
        <button type="button" aria-label="Fermer la fiche" onClick={onClose} className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-zinc-950/70 text-zinc-300 backdrop-blur hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]"><X className="h-4 w-4" /></button>
      </div>
        <div className="flex h-[min(660px,calc(90dvh-3rem))] gap-6 px-2 pb-2 pt-6">
          <aside aria-label="La série" className="flex w-64 shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain">
            <div className="aspect-[2/3] w-44 shrink-0 self-start overflow-hidden rounded-xl bg-zinc-950 shadow-xl shadow-black/50 ring-1 ring-white/10">
              {s.thumb ? <img src={s.thumb} alt={`Affiche de ${s.title}`} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-zinc-700"><Film className="h-10 w-10" aria-hidden="true" /></div>}
            </div>
            <button type="button" onClick={() => onFavorite(!s.favorite)} aria-pressed={!!s.favorite} aria-label={s.favorite ? "Retirer des favoris" : "Ajouter aux favoris"} title={s.favorite ? "Favorite : ses prochaines sorties sont dans le bandeau du Planning" : "Ajouter aux favoris (bandeau « Prochaines sorties » du Planning)"}
              className={cx("inline-flex min-h-10 w-fit items-center gap-2 rounded-full px-4 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", s.favorite ? "bg-[#F27D26] text-zinc-950" : "bg-zinc-900 text-zinc-200 hover:text-[#F27D26]")}>
              <Star className="h-4 w-4" fill={s.favorite ? "currentColor" : "none"} />{s.favorite ? "Favorite" : "Mettre en favori"}
            </button>
            <h2 className="text-2xl font-bold leading-tight text-zinc-50">{s.title}{s.year ? <span className="ml-2 text-base font-normal text-zinc-400">{s.year}</span> : null}</h2>
            <div className="flex flex-wrap gap-1.5">
              <Pill><span aria-hidden="true" className={cx("h-2.5 w-2.5 rounded-full", STATUS_DOT[st] ?? STATUS_DOT["Inconnue"])} />{st}</Pill>
              {s.removed_at && <Pill className="border-red-800 bg-red-950/60 text-red-300">Disparue de Plex</Pill>}
              {s.partage && <Pill><Server className="h-3 w-3 text-zinc-500" aria-hidden="true" /><span title={`Chez ${texteAmi(s.source_name)}`} className="max-w-[16rem] truncate">chez <bdi>{texteAmi(s.source_name)}</bdi></span></Pill>}
              {cats.map((c) => <Pill key={c}><Tag className="h-3 w-3 text-zinc-500" aria-hidden="true" />{c}</Pill>)}
            </div>
            {place && <p className="flex items-center gap-1 text-xs text-zinc-400"><MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" /><span className="truncate">{place}</span></p>}
          </aside>
          <PcTabs panels={{
            desc: <div className="space-y-4">{s.summary ? <Synopsis text={s.summary} /> : <p className="text-sm text-zinc-400">Pas de résumé pour cette série.</p>}<div className="text-xs">{actions}</div></div>,
            apercu: <Glance show={s} audit={audit} next={next} onAnalyze={onAnalyze} onLink={onLink} linked={!!(s.tvmaze_id || s.betaseries_id || s.anilist_id)} only={["eps", "next", "qual", "lang"]} />,
            saisons: audit.state === "none" ? <p className="text-sm text-zinc-400">Pas encore analysée : lancez l'analyse pour voir les saisons.</p> : <Glance show={s} audit={audit} next={next} onAnalyze={onAnalyze} onLink={onLink} linked={!!(s.tvmaze_id || s.betaseries_id || s.anilist_id)} only={["seasons"]} />,
            ql: <QualLangDetail audit={audit} />,
            reglages: <div className="space-y-6 text-xs">{reglages}<div className="rounded-2xl border border-red-950/60 p-4"><h3 className="mb-2 text-sm font-bold text-zinc-200">Zone sensible</h3>{sensible}</div></div>,
          }} />
        </div>
      </>
    );
  }
  return (
    <>
      <div className="sticky top-0 z-10 -mt-4 h-0">
        <button type="button" aria-label="Fermer la fiche" onClick={onClose} className="absolute right-3 top-3 flex h-10 w-10 tel:h-11 tel:w-11 items-center justify-center rounded-full bg-zinc-950/70 text-zinc-300 backdrop-blur hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]"><X className="h-4 w-4" /></button>
      </div>
      <div className="relative -mx-4 mb-3 overflow-hidden border-b border-transparent">
        {s.thumb && <img src={s.thumb} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-40 blur-2xl" />}
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-zinc-950/40 to-zinc-900" />
        <div className="relative flex gap-4 p-4 pr-14 max-[699px]:gap-3 min-[700px]:p-5 min-[700px]:pr-16">
          <div className="aspect-[2/3] w-28 shrink-0 self-start overflow-hidden rounded-xl bg-zinc-950 shadow-xl shadow-black/50 ring-1 ring-white/10 min-[700px]:w-40">
            {s.thumb ? <img src={s.thumb} alt={`Affiche de ${s.title}`} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-zinc-700"><Film className="h-10 w-10" aria-hidden="true" /></div>}
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-start gap-2">
            <button type="button" onClick={() => onFavorite(!s.favorite)} aria-pressed={!!s.favorite} aria-label={s.favorite ? "Retirer des favoris" : "Ajouter aux favoris"} title={s.favorite ? "Favorite : ses prochaines sorties sont dans le bandeau du Planning" : "Ajouter aux favoris (bandeau « Prochaines sorties » du Planning)"}
              className={cx("inline-flex min-h-11 w-fit items-center gap-2 rounded-full px-4 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", s.favorite ? "bg-[#F27D26] text-zinc-950" : "bg-zinc-950/60 text-zinc-200 hover:text-[#F27D26]")}>
              <Star className="h-4 w-4" fill={s.favorite ? "currentColor" : "none"} />{s.favorite ? "Favorite" : "Mettre en favori"}
            </button>
            <h2 className="text-xl font-bold leading-tight text-zinc-50 min-[700px]:text-3xl">{s.title}{s.year ? <span className="ml-2 text-base font-normal text-zinc-400 min-[700px]:text-xl">{s.year}</span> : null}</h2>
            <div className="flex flex-wrap gap-1.5">
              <Pill><span aria-hidden="true" className={cx("h-2.5 w-2.5 rounded-full", STATUS_DOT[st] ?? STATUS_DOT["Inconnue"])} />{st}</Pill>
              {s.removed_at && <Pill className="border-red-800 bg-red-950/60 text-red-300">Disparue de Plex</Pill>}
              {s.partage && <Pill><Server className="h-3 w-3 text-zinc-500" aria-hidden="true" /><span title={`Chez ${texteAmi(s.source_name)}`} className="max-w-[16rem] truncate">chez <bdi>{texteAmi(s.source_name)}</bdi></span></Pill>}
              {cats.slice(0, 3).map((c) => <Pill key={c}><Tag className="h-3 w-3 text-zinc-500" aria-hidden="true" />{c}</Pill>)}
              {cats.length > 3 && <Pill><span title={cats.slice(3).join(", ")}>+{cats.length - 3}</span></Pill>}
            </div>
            {place && <p className="flex items-center gap-1 text-xs text-zinc-400"><MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" /><span className="truncate">{place}</span></p>}
            {s.summary ? <Synopsis text={s.summary} /> : <p className="text-sm text-zinc-400">Pas de résumé pour cette série.</p>}
          </div>
        </div>
      </div>
      <div className="space-y-3 text-xs">
        <Glance show={s} audit={audit} next={next} onAnalyze={onAnalyze} onLink={onLink} linked={!!(s.tvmaze_id || s.betaseries_id || s.anilist_id)} />
        {actions}
        <Disclosure title="Réglages de cette série" hint="Source des dates, lien, liaison">
          {reglages}
        </Disclosure>
        <Disclosure title="Zone sensible" className="border-red-950/60">
          {sensible}
        </Disclosure>
      </div>
    </>
  );
}
