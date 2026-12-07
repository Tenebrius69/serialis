import { memo, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronDown, RefreshCw, SlidersHorizontal, X, Film, Volume2, Captions, MonitorPlay, Layers, MapPin } from "lucide-react";
import type { AuditEpisode, AuditShow, Show } from "../../shared/api";
import { Badge, Disclosure, Info, Button, Modal, ProgressBar, cx, errText, useBackClose } from "../../shared/ui";
import { DrawerFoot, FacetRow, FoldGroups, Group } from "../library/LibraryParts";
import { useMedia } from "../../shared/hooks";
import { SourceCard } from "./SourceCard";
import { audioLabel, isFrench, langLabel, plural, statusLabel, texteAmi } from "../../shared/labels";

// ---------- Données dérivées (une seule fois par série) ----------
export interface ARow {
  s: AuditShow; m?: Show; tl: string; idx: number; aired: number; down: number; missing: number;
  aPres: boolean; aAbs: boolean; aUnk: boolean; sPres: boolean; sAbs: boolean; sUnk: boolean; unread: number;
  hi: boolean; lo: boolean; h264: boolean; hevc: boolean; hdr: boolean; src: string; sec: string;
  /** Nom du serveur d'un ami, seulement s'il faut le mentionner (plus d'un serveur suivi) ; texte nettoyé. */
  chez?: string;
}
export const resNum = (q?: string) => { const v = (q || "").toLowerCase(); if (v === "4k") return 2160; if (v === "sd") return 480; const n = parseInt(v, 10); return Number.isNaN(n) ? 0 : n; };
/** « yes » = une piste française trouvée ; « unk » = pas de française mais au moins une piste sans langue renseignée ; « no » = aucune (piste introuvable, fichier non analysé compris). */
export type LangState = "yes" | "unk" | "no";
const noLang = (l?: string | null) => !l || /^(und|unk|unknown|zxx|mis)$/i.test(l);
export const audioState = (e: AuditEpisode): LangState => {
  if (!e.streams_read) return "no";
  const l = e.audio_languages ?? [];
  return l.some(isFrench) ? "yes" : l.some(noLang) ? "unk" : "no";
};
export const subState = (e: AuditEpisode): LangState => {
  if (!e.streams_read) return "no";
  const t = e.subtitles ?? [];
  return t.some((x) => isFrench(x.language)) ? "yes" : t.some((x) => noLang(x.language)) ? "unk" : "no";
};
export const hasFrAudio = (e: AuditEpisode) => !!e.streams_read && (e.audio_languages ?? []).some(isFrench);
export const hasFrSub = (e: AuditEpisode) => !!e.streams_read && (e.subtitles ?? []).some((t) => isFrench(t.language));

export function toARows(list: AuditShow[], meta: Map<number, Show>): ARow[] {
  return list.map((s, idx) => {
    const m = meta.get(s.id);
    const r: ARow = { s, m, tl: s.title.toLowerCase(), idx, aired: 0, down: 0, missing: 0, aPres: false, aAbs: false, aUnk: false, sPres: false, sAbs: false, sUnk: false, unread: 0, hi: false, lo: false, h264: false, hevc: false, hdr: false, src: m?.source_name || "", sec: m?.section_title || "" };
    for (const se of s.seasons) for (const e of se.episodes) {
      if (e.isAired) { r.aired++; if (e.isDownloaded) r.down++; else r.missing++; }
      if (!e.isDownloaded) continue;
      if (!e.streams_read) r.unread++;
      const as = audioState(e); if (as === "yes") r.aPres = true; else if (as === "unk") r.aUnk = true; else r.aAbs = true;
      const ss = subState(e); if (ss === "yes") r.sPres = true; else if (ss === "unk") r.sUnk = true; else r.sAbs = true;
      const n = resNum(e.quality);
      if (n >= 1080) r.hi = true; else if (n > 0) r.lo = true;
      const c = (e.video_codec || "").toLowerCase();
      if (/^(h264|avc1?)$/.test(c)) r.h264 = true;
      if (/^(hevc|h265|av1)$/.test(c)) r.hevc = true;
      if (e.hdr) r.hdr = true;
    }
    return r;
  });
}

// ---------- Filtres ----------
export interface AF { q: string; ep: "all" | "missing" | "complete"; aud: "" | "yes" | "no" | "unk"; sub: "" | "yes" | "no" | "unk"; res: "" | "hi" | "lo"; codecs: string[]; source: string[]; section: string[] }
export const NO_AF: AF = { q: "", ep: "all", aud: "", sub: "", res: "", codecs: [], source: [], section: [] };
export const AF_KEY = "psp.audit.filters";
export const ASORTS: [string, string][] = [["audit", "Ordre de l'audit"], ["az", "Titre A-Z"], ["missing", "Plus de manquants"], ["progress", "Moins complètes"]];
export const COLS: [string, string][] = [["quality", "Qualité"], ["vcodec", "Codec vidéo"], ["hdr", "HDR"], ["container", "Conteneur"], ["audio", "Audio"], ["alang", "Langues audio"], ["subs", "Sous-titres"]];
export const CODECS: [string, string][] = [["h264", "H.264"], ["hevc", "HEVC / AV1"], ["hdr", "HDR"]];

export function normAF(raw: any): AF {
  const r = raw && typeof raw === "object" ? raw : {};
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const one = <T extends string>(v: unknown, ok: T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  return {
    q: typeof r.q === "string" ? r.q : "", ep: one(r.ep, ["all", "missing", "complete"], "all"), aud: one(r.aud, ["", "yes", "no", "unk"], ""), sub: one(r.sub, ["", "yes", "no", "unk"], ""),
    res: one(r.res, ["", "hi", "lo"], ""), codecs: arr(r.codecs).filter((c) => CODECS.some(([k]) => k === c)), source: arr(r.source), section: arr(r.section),
  };
}
export const afCount = (f: AF) => (f.ep !== "all" ? 1 : 0) + (f.aud ? 1 : 0) + (f.sub ? 1 : 0) + (f.res ? 1 : 0) + f.codecs.length + f.source.length + f.section.length;
export const afActive = (f: AF) => !!f.q.trim() || afCount(f) > 0;

type Key = Exclude<keyof AF, "q">;
const TEST: Record<Key, (r: ARow, f: AF) => boolean> = {
  ep: (r, f) => f.ep === "all" || (f.ep === "missing" ? r.missing > 0 : r.missing === 0),
  aud: (r, f) => !f.aud || (f.aud === "yes" ? r.aPres : f.aud === "unk" ? r.aUnk : r.aAbs),
  sub: (r, f) => !f.sub || (f.sub === "yes" ? r.sPres : f.sub === "unk" ? r.sUnk : r.sAbs),
  res: (r, f) => !f.res || (f.res === "hi" ? r.hi : r.lo),
  codecs: (r, f) => !f.codecs.length || f.codecs.some((c) => (r as any)[c]),
  source: (r, f) => !f.source.length || f.source.includes(r.src),
  section: (r, f) => !f.section.length || f.section.includes(r.sec),
};
const KEYS = Object.keys(TEST) as Key[];
export function applyAF(rows: ARow[], f: AF, skip?: Key): ARow[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter((r) => (!q || r.tl.includes(q)) && KEYS.every((k) => k === skip || TEST[k](r, f)));
}
/** Nombre de séries pour chaque option d'un groupe, selon les AUTRES filtres. */
export function optionCounts(rows: ARow[], f: AF, k: Key, opt: (r: ARow, v: string) => boolean, values: string[]): Record<string, number> {
  const base = applyAF(rows, f, k);
  const out: Record<string, number> = {};
  for (const v of values) out[v] = base.filter((r) => opt(r, v)).length;
  return out;
}
export const OPT: Record<string, (r: ARow, v: string) => boolean> = {
  ep: (r, v) => v === "all" || (v === "missing" ? r.missing > 0 : r.missing === 0),
  aud: (r, v) => v === "" || (v === "yes" ? r.aPres : v === "unk" ? r.aUnk : r.aAbs),
  sub: (r, v) => v === "" || (v === "yes" ? r.sPres : v === "unk" ? r.sUnk : r.sAbs),
  res: (r, v) => v === "" || (v === "hi" ? r.hi : r.lo),
  codecs: (r, v) => !!(r as any)[v],
  source: (r, v) => r.src === v,
  section: (r, v) => r.sec === v,
};

export interface ACounts { ep: Record<string, number>; aud: Record<string, number>; sub: Record<string, number>; res: Record<string, number>; codecs: Record<string, number>; source: [string, number][]; section: [string, number][]; unread: number }

export function AuditPanel({ f, counts, set, toggle, onClose, onReset, drawer, extra, nRes }: { nRes: number; f: AF; onReset: () => void; counts: ACounts; extra?: React.ReactNode; set: (p: Partial<AF>) => void; toggle: (k: "codecs" | "source" | "section", v: string) => void; onClose: () => void; drawer: boolean }) {
  const small = useMedia("(max-width: 699px)");
  const sub = (t: string) => <div className="mb-0.5 mt-1.5 px-1.5 text-xs text-zinc-400">{t}</div>;
  const tri = (k: "aud" | "sub") => ([["", "Peu importe"], ["yes", "Présent"], ["unk", "Langue inconnue"], ["no", "Absent"]] as const).map(([v, l]) => (
    <FacetRow key={v} label={l} resume={v ? `${k === "aud" ? "Audio" : "Sous-titres"} : ${l.toLowerCase()}` : undefined} count={counts[k][v]} on={f[k] === v} onClick={() => set({ [k]: v } as Partial<AF>)} />
  ));
  const body = (
    <>
      {extra}
      <Group title="Épisodes">
        {([["all", "Tous"], ["missing", "Avec manquants"], ["complete", "Complets"]] as const).map(([v, l]) => <FacetRow key={v} label={l} count={counts.ep[v]} on={f.ep === v} onClick={() => set({ ep: v })} />)}
      </Group>
      <Group title="Langues" info={<><b className="text-zinc-100">Présent</b> : au moins un épisode a une piste en français.<br /><b className="text-zinc-100">Langue inconnue</b> : des pistes existent, mais le fichier n'indique pas leur langue.<br /><b className="text-zinc-100">Absent</b> : aucune piste en français trouvée.<br />Une série correspond si au moins un de ses épisodes présents vérifie la condition.</>}>
        {sub("Audio français")}{tri("aud")}
        {sub("Sous-titres français")}{tri("sub")}
        {(() => {
          const note = <p className="mt-2 px-1.5 text-xs leading-snug text-zinc-400 max-[699px]:text-xs">Une série correspond si au moins un de ses épisodes présents vérifie la condition ; une piste introuvable compte comme absente ; « Langue inconnue » = pistes présentes mais sans langue renseignée dans le fichier.</p>;
          return small ? <details className="mt-2 px-1.5"><summary className="min-h-11 cursor-pointer py-3 text-xs text-zinc-400 hover:text-[#F27D26]">Comment ça marche ?</summary>{note}</details> : note;
        })()}
        {counts.unread > 0 && <p className="mt-1 px-1.5 text-xs text-zinc-400">dont {counts.unread} fichier{counts.unread > 1 ? "s" : ""} pas encore analysé{counts.unread > 1 ? "s" : ""}</p>}
      </Group>
      <Group title="Qualité" info="La résolution et le codec sont lus dans les fichiers. 1080p et plus = HD. HEVC et AV1 sont des formats récents : ils demandent un appareil compatible.">
        {([["", "Toutes"], ["hi", "1080 et plus"], ["lo", "Moins de 1080"]] as const).map(([v, l]) => <FacetRow key={v} label={l} count={counts.res[v]} on={f.res === v} onClick={() => set({ res: v })} />)}
        <div className="mt-1.5 border-t pt-1.5 border-zinc-800/60">
          {CODECS.map(([v, l]) => <FacetRow key={v} label={l} count={counts.codecs[v]} on={f.codecs.includes(v)} onClick={() => toggle("codecs", v)} />)}
        </div>
      </Group>
      {counts.source.length > 1 && <Group title="Serveur">{counts.source.map(([v, n]) => <FacetRow key={v} label={v} count={n} on={f.source.includes(v)} onClick={() => toggle("source", v)} />)}</Group>}
      {counts.section.length > 1 && <Group title="Section">{counts.section.map(([v, n]) => <FacetRow key={v} label={v} count={n} on={f.section.includes(v)} onClick={() => toggle("section", v)} />)}</Group>}
    </>
  );
  if (!drawer) return <aside aria-label="Filtres" className="sticky top-14 max-h-[calc(100dvh-8rem)] w-[200px] shrink-0 self-start overflow-y-auto overscroll-contain pr-1">{body}</aside>;
  return (<Modal title="Filtres" onClose={onClose} form footer={<DrawerFoot n={afCount(f)} nRes={nRes} onReset={onReset} onClose={onClose} />}><FoldGroups>{body}</FoldGroups></Modal>);
}
export { SlidersHorizontal };

// ---------- Ligne de série (présentation d'origine) ----------
/** Mention « chez X » d'une série d'ami (nom reçu d'un ami, affiché en texte seulement). */
export const ChezRow = ({ chez }: { chez?: string }) => chez ? <span title={`Chez ${chez}`} className="ml-1.5 font-normal text-xs text-zinc-400">chez <bdi>{chez}</bdi></span> : null;

export const AuditRow = memo(function AuditRow({ r, onOpen }: { r: ARow; onOpen: (id: number) => void }) {
  return (
    <li className="rounded-2xl bg-zinc-900/70 transition-shadow duration-150 hover:ring-1 hover:ring-[#F27D26]/70 motion-reduce:transition-none">
      <button type="button" aria-haspopup="dialog" onClick={() => onOpen(r.s.id)} className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-2xl px-4 py-3 text-left sm:flex">
        <span className="min-w-0 truncate text-sm font-semibold text-zinc-100 sm:flex-1">{r.s.title}<ChezRow chez={r.chez} /></span>
        <span className="text-right text-xs tabular-nums text-zinc-400 sm:order-3 sm:w-16"><b className="font-semibold text-zinc-200">{r.down}</b>/{r.aired}</span>
        <span className="block sm:order-2 sm:w-40"><ProgressBar value={r.down} max={r.aired} /></span>
        <span className="sm:order-1">{r.missing > 0 ? <Badge tone="red">{plural(r.missing, "manquant")}</Badge> : <Badge tone="green">Complet</Badge>}</span>
      </button>
    </li>
  );
});

// ---------- Pop-up de détail ----------
const Pill = ({ children, tone = "zinc" }: { children: React.ReactNode; tone?: "zinc" | "orange" }) =>
  <span className={cx("rounded-full px-1.5 py-0.5 text-xs", tone === "orange" ? "bg-[#F27D26]/20 text-[#F27D26]" : "bg-zinc-800 text-zinc-300")}>{children}</span>;
const None = () => <span className="text-zinc-400">aucune piste</span>;

function Cell({ e, c }: { e: AuditEpisode; c: string }) {
  if (!e.isDownloaded) return <>—</>;
  switch (c) {
    case "quality": return <>{e.quality ? (isNaN(Number(e.quality)) ? e.quality : `${e.quality}p`) : "—"}</>;
    case "vcodec": return <>{e.video_codec?.toUpperCase() ?? "—"}</>;
    case "hdr": return <>{e.hdr ?? "—"}</>;
    case "container": return <>{e.container?.toUpperCase() ?? "—"}</>;
    case "audio": return <>{audioLabel(e.audio_codec, e.audio_channels)}</>;
    case "alang": {
      const l = [...new Set((e.audio_languages ?? []).map(langLabel))];
      return l.length ? <span className="flex flex-wrap gap-1">{l.map((x) => <Pill key={x} tone={x === "Français" ? "orange" : "zinc"}>{x}</Pill>)}</span> : <None />;
    }
    default: {
      const t = e.subtitles ?? [];
      if (!t.length) return <None />;
      return <span className="flex flex-wrap gap-1">{t.map((x, i) => <Pill key={i} tone={isFrench(x.language) ? "orange" : "zinc"}>{langLabel(x.language)}{[x.forced && "forcés", x.sdh && "SDH", x.external && "ext."].filter(Boolean).map((y) => ` · ${y}`).join("")}</Pill>)}</span>;
    }
  }
}

/** Tableau (PC) ou cartes (téléphone) de tous les épisodes d'une saison : affiché à la demande. */
/** Épisode manquant mais présent chez un ami : mention discrète (nom en texte seulement, qualité si connue), sans lien. */
function DispoChez({ e }: { e: AuditEpisode }) {
  const l = e.disponibleChez;
  if (!l?.length) return null;
  const q = (v?: string) => { const t = texteAmi(v, 20); return t ? (isNaN(Number(t)) ? t : `${t}p`) : ""; };
  return <span className="block text-xs font-normal text-zinc-400 max-[699px]:mt-1">disponible chez {l.slice(0, 3).map((x, i) => <span key={x.source}>{i > 0 && ", "}<bdi>{texteAmi(x.nom)}</bdi>{q(x.qualite) && ` (${q(x.qualite)})`}</span>)}</span>;
}
function SeasonDetail({ se, cols }: { se: AuditShow["seasons"][number]; cols: string[] }) {
  const vis = COLS.filter(([c]) => cols.includes(c));
  return (
    <div className="mt-3">
        <ul className="divide-y divide-zinc-800/80 min-[700px]:hidden">
          {se.episodes.map((e) => {
            const mi = e.isAired && !e.isDownloaded;
            return (
              <li key={e.number} className={cx("py-2.5 text-xs", mi && "text-[#F27D26]", !mi && !e.isDownloaded && "text-zinc-400")}>
                <div className="flex items-center justify-between gap-2"><span className="font-bold" title={titleOf(e)}>E{String(e.number).padStart(2, "0")}</span>
                  <span className="flex items-center gap-2">{e.isDownloaded && <span className="text-zinc-300">{e.quality ? (isNaN(Number(e.quality)) ? e.quality : `${e.quality}p`) : "—"}</span>}<span>{e.isDownloaded ? (e.isWatched ? "présent · vu" : "présent") : e.isAired ? "manquant" : "à venir"}</span></span></div>
                {mi && <DispoChez e={e} />}
                {e.isDownloaded && (
                  <dl className="mt-2 grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1.5 text-zinc-300">
                    <dt className="text-zinc-400">Audio</dt><dd><Cell e={e} c="alang" /></dd>
                    <dt className="text-zinc-400">Sous-titres</dt><dd><Cell e={e} c="subs" /></dd>
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
        <div className="overflow-x-auto max-[699px]:hidden">
          <table className="w-full text-left text-xs">
            <thead className="text-zinc-400"><tr><th className="py-1 pr-3">Épisode</th><th className="pr-3">État</th>{vis.map(([c, l]) => <th key={c} className="pr-3">{l}</th>)}</tr></thead>
            <tbody>
              {se.episodes.map((e) => {
                const mi = e.isAired && !e.isDownloaded;
                return (
                  <tr key={e.number} className={cx("border-t border-zinc-800", mi ? "text-[#F27D26]" : e.isDownloaded ? "text-zinc-300" : "text-zinc-400")}>
                    <td className="py-1 pr-3 font-semibold" title={titleOf(e)}>E{String(e.number).padStart(2, "0")}</td>
                    <td className="whitespace-nowrap pr-3">{e.isDownloaded ? (e.isWatched ? "présent · vu" : "présent") : e.isAired ? "manquant" : "à venir"}{mi && <DispoChez e={e} />}</td>
                    {vis.map(([c]) => <td key={c} className="whitespace-nowrap pr-3"><Cell e={e} c={c} /></td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
    </div>
  );
}

const titleOf = (e: AuditEpisode) => e.name ?? e.title;
/** Suites d'épisodes manquants consécutifs (3, 4, 5 -> une suite). */
const runsOf = (l: AuditEpisode[]): AuditEpisode[][] => {
  const out: AuditEpisode[][] = [];
  for (const e of [...l].sort((a, b) => a.number - b.number)) {
    const r = out[out.length - 1];
    if (r && e.number === r[r.length - 1].number + 1) r.push(e); else if (!r || e.number !== r[r.length - 1].number) out.push([e]);
  }
  return out;
};
const RUNS = 24, TITLES = 8;
/** Résumé d'une saison : jauge, puis les épisodes manquants en pastilles ; une suite = premier et dernier reliés par un trait. Toucher une pastille donne les titres ; toucher l'en-tête, le détail. */
function SeasonCard({ se, cols }: { se: AuditShow["seasons"][number]; cols: string[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const [detail, setDetail] = useState(false);
  const total = se.episodes.length, have = se.episodes.filter((e) => e.isDownloaded).length;
  const miss = se.episodes.filter((e) => e.isAired && !e.isDownloaded), future = total - have - miss.length;
  const name = se.season === 0 ? "Épisodes spéciaux" : `Saison ${se.season}`;
  const status = miss.length === 0
    ? (have === 0 ? "pas encore diffusée" : future ? `à jour, ${future} à venir` : "complète")
    : `${have === 0 ? "tout manque" : plural(miss.length, "manquant")}${future ? `, ${future} à venir` : ""}`;
  const runs = runsOf(miss), shown = all ? runs : runs.slice(0, RUNS);
  const cur = runs.find((r) => r[0].number === sel);
  const when = (e: AuditEpisode) => { const d = e.airstamp ? new Date(e.airstamp) : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : ""; };
  const code = (e: AuditEpisode) => `E${String(e.number).padStart(2, "0")}`;
  const line = (e: AuditEpisode) => `${code(e)}${titleOf(e) ? ` · ${titleOf(e)}` : ""}${when(e) ? ` · ${when(e)}` : ""}`;
  const label = (r: AuditEpisode[]) => r.length === 1
    ? `${name}, épisode ${r[0].number} manquant${titleOf(r[0]) ? ` : ${titleOf(r[0])}` : ""}${when(r[0]) ? `, diffusé le ${when(r[0])}` : ""}`
    : `${name}, épisodes ${r[0].number} à ${r[r.length - 1].number} manquants (${r.length})`;
  const pct = (n: number) => ({ width: `${(n / Math.max(total, 1)) * 100}%` });
  return (
    <section aria-label={name} className="mb-2.5 rounded-2xl bg-zinc-950/60 px-4 py-2.5">
      <button type="button" aria-expanded={detail} onClick={() => setDetail(!detail)} title={detail ? "Masquer le détail des épisodes" : "Voir le détail des épisodes"}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl text-left transition-colors duration-150 motion-reduce:transition-none hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2"><h3 className="shrink-0 whitespace-nowrap text-sm font-bold text-zinc-100">{name}</h3><span className={cx("min-w-0 truncate text-xs", miss.length ? "text-red-400" : "text-zinc-400")}>{status}</span></span>
          <span className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true">
            {have > 0 && <span className="rounded-full bg-[#F27D26]" style={pct(have)} />}{miss.length > 0 && <span className="rounded-full bg-red-500" style={pct(miss.length)} />}
          </span>
        </span>
        <span className="shrink-0 text-xs tabular-nums text-zinc-300"><b className="text-sm text-zinc-100">{have}</b> / {total}<span className="sr-only"> épisodes dans Plex</span></span>
        <ChevronDown aria-hidden="true" className={cx("h-4 w-4 shrink-0 text-zinc-400 transition-transform motion-reduce:transition-none", !detail && "-rotate-90")} />
      </button>
      {miss.length > 0 && (
        <>
          <ul className="mt-1.5 flex flex-wrap gap-2 pb-1" aria-label="Épisodes manquants">
            {shown.map((r) => {
              const on = sel === r[0].number, last = r[r.length - 1];
              const dot = cx("flex h-9 min-w-9 items-center justify-center rounded-full px-1 transition-colors duration-150 motion-reduce:transition-none tel:h-11 tel:min-w-11", on ? "bg-red-500 text-zinc-950" : "bg-red-500/25 text-red-100 group-hover:bg-red-500/40");
              return (
                <li key={r[0].number}>
                  <button type="button" aria-pressed={on} aria-label={label(r)} title={label(r)} onClick={() => setSel(on ? null : r[0].number)}
                    className="group flex items-center rounded-full text-xs font-bold tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#F27D26]">
                    <span className={dot}>{r[0].number}</span>
                    {r.length > 1 && <>
                      <span aria-hidden="true" className="flex items-center">
                        <span className={cx("h-1 bg-red-500/70", r.length > 2 ? "w-3 rounded-r-full" : "w-4")} />
                        {r.length > 2 && <><span className="whitespace-nowrap px-1.5 font-normal text-zinc-200">{r.length} ép.</span><span className="h-1 w-3 rounded-l-full bg-red-500/70" /></>}
                      </span>
                      <span className={dot}>{last.number}</span>
                    </>}
                  </button>
                </li>
              );
            })}
            {runs.length > shown.length && <li><button type="button" onClick={() => setAll(true)} aria-label={`Afficher les ${runs.length - shown.length} autres groupes d'épisodes manquants`} className="flex h-9 items-center rounded-full bg-zinc-800 px-3.5 text-xs font-bold text-zinc-200 hover:text-[#F27D26] tel:h-11">+{runs.length - shown.length}</button></li>}
          </ul>
          <div aria-live="polite" className={cx("pb-1 text-xs text-zinc-300", !cur && "sr-only")}>
            {cur && (cur.length === 1 ? <p>{line(cur[0])}</p> : <>
              <p className="font-semibold text-zinc-100">{code(cur[0])} à {code(cur[cur.length - 1])} : {plural(cur.length, "épisode")} à la suite</p>
              <ul className="mt-1 space-y-0.5">{cur.slice(0, TITLES).map((x) => <li key={x.number}>{line(x)}</li>)}</ul>
              {cur.length > TITLES && <p className="mt-0.5 text-zinc-400">… et {cur.length - TITLES} de plus : touchez l'en-tête de la saison pour tout voir.</p>}
            </>)}
          </div>
        </>
      )}
      {detail && <SeasonDetail se={se} cols={cols} />}
    </section>
  );
}


/** look : « frame » = cadre (fiche série) ; « page » et « sheet » = surface douce sur la page ou dans une fiche ; « bare » = sans surface, dans un bloc qui en a déjà une. */
const CARD = { frame: "border bg-zinc-950/60 p-3 rounded-2xl border-transparent tel:p-4", page: "bg-zinc-900/70 p-4", sheet: "bg-zinc-950/60 p-4", bare: "" };
export function Card({ title, icon: Icon, children, info, look = "frame" }: { title: string; icon: typeof Layers; children: React.ReactNode; info?: React.ReactNode; look?: keyof typeof CARD }) {
  return (
    <div className={CARD[look]}>
      <div className={cx("mb-2 flex items-center gap-1.5", look === "frame" ? "text-xs uppercase tracking-wide tel:text-sm tel:font-bold tel:normal-case tel:tracking-normal text-zinc-100" : "text-sm font-bold")}><Icon className="h-3.5 w-3.5" aria-hidden="true" />{title}{info && <Info sujet={title}>{info}</Info>}</div>
      {children}
    </div>
  );
}
export function Legend({ color, label, n, strong }: { color: string; label: string; n: number; strong?: boolean }) {
  return <li className="flex items-center gap-1.5"><span className={cx("h-2 w-2 rounded-full", color)} aria-hidden="true" /><span className="text-zinc-400">{label}</span><span className={cx("ml-auto pl-2 font-semibold tabular-nums", strong ? "text-red-400" : "text-zinc-100")}>{n}</span></li>;
}
export function Donut({ present, missing, future }: { present: number; missing: number; future: number }) {
  const t = Math.max(present + missing + future, 1), R = 26, W = 8, C = 2 * Math.PI * R;
  const seg = ([[present, "#F27D26"], [missing, "#ef4444"], [future, "#52525b"]] as const).filter(([n]) => n > 0);
  // Bouts arrondis : chaque part est raccourcie d'une épaisseur (plus 2 px de jour) ; une part seule fait le tour complet.
  const cut = seg.length > 1 ? W + 2 : 0;
  let off = 0;
  const pct = Math.round((present / Math.max(present + missing, 1)) * 100);
  return (
    <svg width="72" height="72" viewBox="0 0 72 72" role="img" aria-label={`${present} épisodes présents, ${missing} manquants`} className="shrink-0">
      <circle cx="36" cy="36" r={R} fill="none" stroke="#27272a" strokeWidth={W} />
      {seg.map(([n, c], i) => { const len = (n / t) * C, on = Math.max(len - cut, 0.01); const el = <circle key={i} cx="36" cy="36" r={R} fill="none" stroke={c} strokeWidth={W} strokeLinecap={cut ? "round" : "butt"} strokeDasharray={`${on} ${C - on}`} strokeDashoffset={-(off + (len - on) / 2)} transform="rotate(-90 36 36)" />; off += len; return el; })}
      <text x="36" y="40" textAnchor="middle" className="fill-zinc-100" style={{ fontSize: 14, fontWeight: 700 }}>{pct}%</text>
    </svg>
  );
}
export function StackBar({ parts }: { parts: { label: string; n: number; cls: string }[] }) {
  const t = parts.reduce((n, p) => n + p.n, 0) || 1;
  return (
    <div className="mt-2">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-zinc-800" role="img" aria-label={parts.map((p) => `${p.label} : ${p.n}`).join(", ")}>
        {parts.map((p) => <span key={p.label} className={cx("rounded-full", p.cls)} style={{ width: `${(p.n / t) * 100}%` }} />)}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-zinc-400">{parts.map((p) => <li key={p.label} className="flex items-center gap-1"><span className={cx("h-2 w-2 rounded-full", p.cls)} aria-hidden="true" />{p.label} <span className="text-zinc-100 tabular-nums">{p.n}</span></li>)}</ul>
    </div>
  );
}
/** Bloc langue : verdict + barre (français / langue inconnue / absent) sur les épisodes présents. */
function LangBlock({ st, n, yes, part }: { st: { yes: number; unk: number; no: number }; n: number; yes: string; part: string }) {
  const verdict = n === 0 ? "—" : st.yes === n ? yes : st.yes > 0 ? part : st.unk > 0 ? "Langue inconnue" : "Absent";
  const tone = n === 0 ? "text-zinc-400" : st.yes === n ? "text-green-400" : st.yes > 0 ? "text-amber-400" : st.unk > 0 ? "text-amber-400" : "text-red-400";
  return (
    <>
      <div className={cx("text-lg font-bold", tone)}>{verdict}</div>
      {n > 0 && <StackBar parts={[{ label: "Français", n: st.yes, cls: "bg-green-500" }, { label: "Inconnue", n: st.unk, cls: "bg-amber-400" }, { label: "Absente", n: st.no, cls: "bg-zinc-600" }].filter((p) => p.n > 0)} />}
    </>
  );
}
/** Position dans la liste filtrée affichée et passage à la série précédente / suivante. */
export interface AuditNav { pos: number; total: number; onPrev: (() => void) | null; onNext: (() => void) | null }
export function AuditDetail({ r, cols, setCols, onClose, onReaudit, onLinked, nav }: { r: ARow; cols: string[]; setCols: (c: string[]) => void; onClose: () => void; onReaudit: () => Promise<void>; onLinked?: (id: number) => void; nav?: AuditNav }) {
  const { s, m } = r;
  const navRef = useRef(nav);
  navRef.current = nav;
  // ← → : série précédente / suivante (sauf saisie dans un champ, ou avec une touche de modification : réservées au cube).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.defaultPrevented || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
      const go = e.key === "ArrowLeft" ? navRef.current?.onPrev : navRef.current?.onNext;
      if (go) { e.preventDefault(); go(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const [busy, setBusy] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const colsBox = useRef<HTMLDivElement>(null);
  // Menu « Colonnes » : se ferme en cliquant ailleurs, ou par Échap (sans fermer la fiche).
  useEffect(() => {
    if (!colsOpen) return;
    const away = (e: PointerEvent) => { if (!colsBox.current?.contains(e.target as Node)) setColsOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setColsOpen(false); colsBox.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); };
  }, [colsOpen]);
  const small = useMedia("(max-width: 699px)");
  const present = s.seasons.flatMap((x) => x.episodes).filter((e) => e.isDownloaded);
  const freq = new Map<string, number>();
  for (const e of present) if (e.quality) freq.set(e.quality, (freq.get(e.quality) ?? 0) + 1);
  const dom = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const total = s.seasons.reduce((n, x) => n + x.episodes.length, 0);
  const aStates = { yes: 0, unk: 0, no: 0 }, sStates = { yes: 0, unk: 0, no: 0 };
  for (const e of present) { aStates[audioState(e)]++; sStates[subState(e)]++; }
  const qual = [...freq.entries()].sort((a, b) => resNum(b[0]) - resNum(a[0]));
  const thumb = m?.thumb ?? s.thumb;
  const st = statusLabel(m?.status ?? s.status);
  const go = async () => { setBusy(true); try { await onReaudit(); } finally { setBusy(false); } };
  const header = (
    <div className="flex items-start gap-3 border-b border-zinc-800 p-4 max-[699px]:flex-wrap max-[699px]:border-b-0 max-[699px]:pb-0">
      <span className="h-20 w-14 shrink-0 overflow-hidden rounded-xl bg-zinc-950 max-[699px]:h-24 max-[699px]:w-16">{thumb ? <img src={thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Film className="mx-auto mt-[45%] h-5 w-5 text-zinc-700" aria-hidden="true" />}</span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-bold leading-snug max-[699px]:line-clamp-2 max-[699px]:text-lg max-[699px]:leading-6 text-[#F27D26]">{s.title}{m?.year ? <span className="ml-2 text-sm font-normal text-zinc-400">({m.year})</span> : null}<ChezRow chez={r.chez} /></h2>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400"><Layers className="h-3.5 w-3.5" aria-hidden="true" />{s.seasons.length} saison{s.seasons.length > 1 ? "s" : ""} · {total} épisode{total > 1 ? "s" : ""}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 min-[700px]:hidden"><Badge>{st}</Badge>{(m?.section_title || m?.source_name) && <span className="flex min-w-0 items-center gap-1 text-xs text-zinc-400"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{[m?.section_title, m?.source_name].filter(Boolean).join(" · ")}</span></span>}</div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 text-right max-[699px]:hidden">
        <Badge>{st}</Badge>
        {(m?.section_title || m?.source_name) && <span className="flex items-center gap-1 text-xs text-zinc-400"><MapPin className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />{[m?.section_title, m?.source_name].filter(Boolean).join(" · ")}</span>}
      </div>
      {nav && nav.total > 1 && (
        <div role="group" aria-label="Navigation entre les séries" className="flex shrink-0 items-center max-[699px]:order-last max-[699px]:w-full max-[699px]:justify-between max-[699px]:rounded-full max-[699px]:bg-zinc-800/50 max-[699px]:[&_button]:h-11 max-[699px]:[&_button]:w-16">
          <button type="button" aria-label="Série précédente" title="Série précédente (←)" disabled={!nav.onPrev} onClick={nav.onPrev ?? undefined} className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-300 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] disabled:cursor-default disabled:text-zinc-600 disabled:hover:text-zinc-600"><ChevronLeft className="h-4 w-4" /></button>
          <span aria-live="polite" className="min-w-[3.25rem] whitespace-nowrap text-center text-xs tabular-nums text-zinc-400">{nav.pos} / {nav.total}</span>
          <button type="button" aria-label="Série suivante" title="Série suivante (→)" disabled={!nav.onNext} onClick={nav.onNext ?? undefined} className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-300 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] disabled:cursor-default disabled:text-zinc-600 disabled:hover:text-zinc-600"><ChevronRight className="h-4 w-4" /></button>
        </div>
      )}
      <button type="button" aria-label="Fermer" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full max-[699px]:h-11 max-[699px]:w-11 max-[699px]:bg-zinc-800/50 text-zinc-400 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]"><X className="h-4 w-4" /></button>
    </div>
  );
  const footer = (
    <div className="relative flex flex-wrap items-center gap-2 border-t border-zinc-800 p-3 max-[699px]:border-t-0 max-[699px]:px-4 max-[699px]:pt-2">
      <div ref={colsBox} className="relative max-[699px]:hidden">
        <Button variant="quiet" aria-expanded={colsOpen} onClick={() => setColsOpen(!colsOpen)} className="max-[699px]:min-h-10">Colonnes ({cols.length})</Button>
        {colsOpen && (
          <div className="absolute bottom-full left-0 z-10 mb-1 space-y-1 rounded-2xl bg-zinc-800 p-3 text-xs shadow-xl shadow-black/60">
            {COLS.map(([c, l]) => <label key={c} className="flex min-h-7 items-center gap-2 whitespace-nowrap"><input type="checkbox" className="accent-[#F27D26]" checked={cols.includes(c)} onChange={() => setCols(cols.includes(c) ? cols.filter((x) => x !== c) : [...cols, c])} />{l}</label>)}
          </div>
        )}
      </div>
      <Button variant="soft" onClick={go} disabled={busy}><RefreshCw className={cx("h-3.5 w-3.5", busy && "animate-spin")} />{busy ? "Audit en cours…" : "Re-auditer"}</Button>
      <Button variant="quiet" onClick={onClose} className="ml-auto">Fermer</Button>
    </div>
  );
  const extra = (
    <>
        <Card look={small ? "bare" : "sheet"} title="Qualité" icon={MonitorPlay} info="La résolution la plus fréquente de la série et la répartition des autres, d'après vos fichiers.">
          {qual.length ? (<>
            <div className="text-lg font-bold text-zinc-100">{dom ? (isNaN(Number(dom)) ? dom : `${dom}p`) : "—"}<span className="ml-1.5 text-xs font-normal text-zinc-400">dominante</span></div>
            <StackBar parts={qual.map(([q, n], i) => ({ label: isNaN(Number(q)) ? q : `${q}p`, n, cls: ["bg-[#F27D26]", "bg-amber-400", "bg-zinc-400", "bg-zinc-600"][Math.min(i, 3)] }))} />
          </>) : <p className="text-xs text-zinc-400">Aucun fichier présent.</p>}
        </Card>
        <Card look={small ? "bare" : "sheet"} title="Audio français" icon={Volume2} info="Combien d'épisodes présents ont une piste audio en français."><LangBlock st={aStates} n={present.length} yes="Oui" part="Partiel" /></Card>
        <Card look={small ? "bare" : "sheet"} title="Sous-titres français" icon={Captions} info="Combien d'épisodes présents ont des sous-titres en français."><LangBlock st={sStates} n={present.length} yes="Présents" part="Partiels" /></Card>
    </>
  );
  return (
    <Modal form wide title={s.title} onClose={onClose} header={header} footer={footer}>
      <section aria-label="Résumé" className="mb-3 grid grid-cols-1 gap-3 min-[700px]:mb-5 min-[560px]:grid-cols-2 pc:grid-cols-4">
        <Card look="sheet" title="Épisodes" icon={Layers} info="Combien d'épisodes déjà sortis sont présents sur votre serveur, et combien manquent.">
          <div className="flex items-center gap-4">
            <Donut present={r.down} missing={r.missing} future={Math.max(total - r.aired, 0)} />
            <ul className="space-y-0.5 text-xs max-[699px]:flex-1">
              <Legend color="bg-[#F27D26]" label="Présents" n={r.down} />
              <Legend color="bg-red-500" label="Manquants" n={r.missing} strong={r.missing > 0} />
              {total - r.aired > 0 && <Legend color="bg-zinc-600" label="À venir" n={total - r.aired} />}
            </ul>
          </div>
        </Card>
        {!small && extra}
      </section>
      <section aria-label="Source des dates" className="mb-3 min-[700px]:mb-5"><SourceCard id={s.id} ratingKey={s.rating_key} title={s.title} year={m?.year ?? null} look={small ? "bare" : "sheet"} onChanged={() => onLinked?.(s.id)} onReaudit={onReaudit} /></section>
      {!s.seasons.length && <p className="py-6 text-center text-zinc-400">Aucun épisode connu pour cette série.</p>}
      {s.seasons.map((se) => <SeasonCard key={se.season} se={se} cols={cols} />)}
      {small && <Disclosure title="Qualité et langues" className="!rounded-2xl !border-0 !bg-zinc-950/60 [&>div+div]:!border-t-0 [&>div+div]:!pt-1"><div className="grid grid-cols-1 gap-5">{extra}</div></Disclosure>}
    </Modal>
  );
}
export { errText };
