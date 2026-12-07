import { useEffect, useMemo, useState } from "react";
import { Clapperboard, ChevronRight, Film, Link2, Sparkles, X } from "lucide-react";
import { api, type IdentItem, type IdentKind, type Identification, type RelinkResult, type Show, type TypesResult } from "../../shared/api";
import { Button, Empty, ErrorBox, Loading, ProgressBar, Select, cx, errText, useDialog, useProgress } from "../../shared/ui";
import { plural } from "../../shared/labels";
import { IdentSplit } from "./IdentSplit";
import { useMedia } from "../../shared/hooks";

const PAGE = 120;
const tb = "tel:min-h-11 tel:min-w-11 justify-center";
export const KINDS: [IdentKind, string, string][] = [
  ["unlinked", "Non reliées", "Non reliée"],
  ["numbering", "Numérotation différente", "Numérotation différente"],
  ["doubtful", "Liaison douteuse", "Liaison douteuse"],
];
// Trois nuances du thème « identification » (violet), comme dans le tableau de bord.
export type IdentFilter = IdentKind | "all" | "confirmed";
export const KIND_CLS: Record<IdentKind, string> = {
  unlinked: "bg-violet-400 text-zinc-950 font-semibold",
  numbering: "bg-violet-400/25 text-violet-100",
  doubtful: "bg-violet-400/10 text-violet-200",
};
export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Nombre de filtres actifs du volet Identification (type et section). */
export const identFilterCount = (k: IdentFilter, sec: string) => (k !== "all" ? 1 : 0) + (sec ? 1 : 0);

export function relinkSummary(r: RelinkResult): string {
  const p = [`${plural(r.linked, "série reliée", "séries reliées")}`];
  if (r.viaAnilist) p.push(`${plural(r.viaAnilist, "reliée", "reliées")} par AniList`);
  if (r.notFound) p.push(`${plural(r.notFound, "introuvable")}`);
  if (r.conflicts) p.push(`${plural(r.conflicts, "conflit")}`);
  if (r.failed) p.push(`${plural(r.failed, "erreur réseau", "erreurs réseau")}`);
  p.push(r.remaining ? `${plural(r.remaining, "série restante", "séries restantes")}` : "plus aucune série restante");
  return p.join(" · ");
}

/** « Relier automatiquement » : bouton, confirmation, avancement et résultat. Utilisé dans le volet Identification et dans le tableau de bord. */
export function RelinkBox({ n: nUn, onDone, className }: { n: number; onDone: () => void; className?: string }) {
  const { confirm, notify } = useDialog();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<RelinkResult | null>(null);
  const bars = useProgress(busy, (k) => k === "identify");
  const relink = async () => {
    if (!(await confirm({ title: "Relier automatiquement", message: `${plural(nUn, "série non reliée", "séries non reliées")} : l'application interroge Plex et le site de dates pour les retrouver. Aucune liaison existante n'est modifiée. Cela peut prendre quelques minutes ; vous pouvez rester sur cette page.`, confirmLabel: "Relier" }))) return;
    setBusy(true); setRes(null);
    try { const r = await api.relink(); setRes(r); notify(`Identification terminée : ${plural(r.linked, "série reliée", "séries reliées")}`); onDone(); }
    catch (e) { notify((e as { status?: number }).status === 409 ? "Une identification est déjà en cours" : errText(e), "err"); }
    finally { setBusy(false); }
  };
  if (nUn === 0 && !busy && !res) return null;
  return (
    <div className={className}>
      {nUn > 0 && <Button variant="soft" onClick={relink} disabled={busy} className="min-h-11 w-full justify-center pc:min-h-10"><Sparkles className="h-4 w-4" />{busy ? "Identification en cours…" : `Relier automatiquement (${nUn})`}</Button>}
      {busy && bars.map(([k, s]) => <div key={k} className="mt-3"><ProgressBar value={s.current} max={s.total} label={s.label || "Identification en cours…"} /></div>)}
      {busy && !bars.length && <Loading label="Identification en cours…" />}
      {res && (
        <div role="status" className="mt-3 flex items-start gap-2 rounded-2xl bg-zinc-800/60 px-4 py-3 text-sm text-zinc-200">
          <span className="flex-1"><b>Résultat : </b>{relinkSummary(res)}.</span>
          <button type="button" aria-label="Fermer le résultat" onClick={() => setRes(null)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-[#F27D26] tel:h-11 tel:w-11"><X className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}

/** « Contrôler les animés » : lit sur le site le type des séries rangées en animation, pour repérer une adaptation avec acteurs. */
export function TypesBox({ n, onDone, className }: { n: number; onDone: () => void; className?: string }) {
  const { confirm, notify } = useDialog();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<TypesResult | null>(null);
  const bars = useProgress(busy, (k) => k === "types");
  const run = async () => {
    if (!(await confirm({ title: "Contrôler les animés", message: `${plural(n, "série d'animation", "séries d'animation")} : l'application demande au site de dates si la série reliée est bien de l'animation. Aucune liaison n'est modifiée. Cela peut prendre plusieurs minutes ; vous pouvez rester sur cette page.`, confirmLabel: "Contrôler" }))) return;
    setBusy(true); setRes(null);
    try { const r = await api.checkTypes(); setRes(r); notify(`Contrôle terminé : ${plural(r.checked, "série")}`); onDone(); }
    catch (e) { notify((e as { status?: number }).status === 409 ? "Un contrôle des animés est déjà en cours" : errText(e), "err"); }
    finally { setBusy(false); }
  };
  if (n === 0 && !busy && !res) return null;
  return (
    <div className={className}>
      {(n > 0 || busy) && <Button variant="quiet" onClick={run} disabled={busy} className="min-h-11 w-full justify-center pc:min-h-10"><Clapperboard className="h-4 w-4" />{busy ? "Contrôle en cours…" : `Contrôler les animés (${n})`}</Button>}
      {busy && bars.map(([k, s]) => <div key={k} className="mt-3"><ProgressBar value={s.current} max={s.total} label={s.label || "Contrôle des animés…"} /></div>)}
      {res && <p role="status" className="mt-2 text-xs text-zinc-200"><b>Résultat : </b>{plural(res.checked, "série contrôlée", "séries contrôlées")} · {res.notAnimation ? `${plural(res.notAnimation, "série")} à vérifier (pas de l'animation)` : "toutes sont de l'animation"}{res.failed ? ` · ${plural(res.failed, "échec")}` : ""}{res.remaining ? ` · ${plural(res.remaining, "restante")}` : ""}.</p>}
    </div>
  );
}

/** Volet « Identification » de l'Audit : séries à relier ou à vérifier. La boîte de liaison est celle de la Bibliothèque. */
export function IdentPane({ data, error, loading, reload, q, kind, setKind, section, setSection, onLink, onSheet, canAct, onDone, meta, onLinked }: {
  data: Identification | null; error: string | null; loading: boolean; reload: () => void;
  q: string; kind: IdentFilter; setKind: (k: IdentFilter) => void; section: string; setSection: (s: string) => void;
  onLink: (id: number) => void; onSheet: (id: number) => void; canAct: boolean; onDone: () => void;
  meta: Map<number, Show>; onLinked: (id: number) => void;
}) {
  const { notify } = useDialog();
  const wide = useMedia("(min-width: 1100px)");
  const [limit, setLimit] = useState(PAGE);
  const items = data?.items ?? [];
  const confirmedAll = data?.confirmedItems ?? [];
  const isConf = kind === "confirmed";
  const nq = norm(q.trim());
  const shown = useMemo(() => (isConf ? confirmedAll : items).filter((i) => (kind === "all" || kind === "confirmed" || i.kinds.includes(kind)) && (!section || i.section_title === section) && (!nq || norm(i.title).includes(nq))), [items, confirmedAll, kind, isConf, section, nq]);
  const sections = useMemo(() => [...new Set((isConf ? confirmedAll : items).map((i) => i.section_title).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "fr")), [items, confirmedAll, isConf]);
  useEffect(() => { if (isConf && data && !confirmedAll.length) setKind("all"); }, [isConf, data, confirmedAll.length, setKind]);
  const confirm = async (id: number, ok: boolean) => {
    try { await api.confirmLink(id, ok); notify(ok ? "Liaison confirmée : la série quitte la liste (filtre « Confirmées » pour la retrouver)" : "Série remise à vérifier"); reload(); return true; }
    catch (e) { notify((e as { status?: number }).status === 404 ? "Confirmation indisponible : le serveur n'est pas encore à jour" : errText(e), "err"); return false; }
  };
  useEffect(() => { setLimit(PAGE); }, [kind, section, nq]);
  const nUn = data?.counts.unlinked ?? 0;


  if (!data && loading) return <Loading />;
  if (!data) return <ErrorBox error={error ?? "Identification indisponible"} retry={reload} />;
  const pill = (k: IdentFilter, label: string, n: number) => (
    <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
      className={cx("inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs transition-colors duration-150 motion-reduce:transition-none tel:min-h-11", kind === k ? "bg-[#F27D26]/20 font-semibold text-[#F27D26]" : "bg-zinc-900 text-zinc-300 hover:text-[#F27D26]")}>
      {label}<span className={cx("tabular-nums", kind === k ? "text-[#F27D26]" : "text-zinc-400")}>{n}</span>
    </button>
  );
  const nConf = confirmedAll.length;
  const filters = (
    <div className="mb-3 flex flex-wrap items-center gap-2 tel:-mx-4 tel:mb-1 sm:tel:-mx-6">
      <div id="ident-filters" role="group" aria-label="Filtrer par type" className="psp-defile flex gap-1.5 tel:w-full tel:overflow-x-auto tel:px-4 tel:py-1 sm:tel:px-6 pc:flex-wrap">
        {pill("all", "Toutes", items.length)}
        {KINDS.map(([k, l]) => pill(k, l, data.counts[k] ?? 0))}
        {nConf > 0 && pill("confirmed", "Confirmées", nConf)}
      </div>
    </div>
  );
  const bar = (
    <div className="mb-3 flex items-center justify-between gap-3">
      <p role="status" aria-live="polite" className="px-1 text-xs text-zinc-400">{plural(shown.length, "série")} sur {isConf ? nConf : items.length}</p>
      {sections.length > 1 && (
        <Select aria-label="Section" value={section} onChange={(e) => setSection(e.target.value)} className="min-w-0 tel:min-h-11 rounded-full border-transparent bg-zinc-900 tel:px-3">
          <option value="">Toutes les sections</option>
          {sections.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      )}
    </div>
  );
  const boxes = (
    <>
      <RelinkBox n={nUn} onDone={onDone} className="mb-3" />
      <TypesBox n={data.pendingTypes ?? 0} onDone={onDone} className="mb-3" />
      {error && <div className="mb-3"><ErrorBox error={error} retry={reload} /></div>}
    </>
  );
  const none = !items.length && !nConf ? <Empty>Toutes vos séries sont identifiées.</Empty>
    : <Empty>Aucune série ne correspond.<Button onClick={() => { setKind("all"); setSection(""); }} className={tb}>Tout afficher</Button></Empty>;
  if (wide) return (
    <IdentSplit head={<><div className="flex flex-wrap items-center gap-x-5 gap-y-2 [&>div]:mb-0">{filters}{bar}</div><div className="mt-2 grid max-w-2xl grid-cols-2 items-start gap-x-3 empty:hidden [&>div]:mb-0">{boxes}</div></>} list={shown} confirmedMode={isConf} empty={none} canAct={canAct} meta={meta} onSheet={onSheet}
      onLinked={onLinked} onConfirm={confirm} />
  );
  return (
    <div>
      {filters}{bar}{boxes}
      {!shown.length ? none
        : <ul className="space-y-2">{shown.slice(0, limit).map((i) => <IdentRow key={i.id} i={i} canAct={canAct} onLink={onLink} onSheet={onSheet} onUnconfirm={isConf ? () => confirm(i.id, false) : undefined} />)}</ul>}
      {shown.length > limit && <div className="mt-4 flex justify-center"><Button variant="quiet" onClick={() => setLimit((l) => l + PAGE)} className={tb}>Afficher plus ({shown.length - limit} restantes)</Button></div>}
    </div>
  );
}

export function IdentRow({ i, canAct, onLink, onSheet, onUnconfirm }: { i: IdentItem; canAct: boolean; onLink: (id: number) => void; onSheet: (id: number) => void; onUnconfirm?: () => void }) {
  const un = i.kinds.includes("unlinked");
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-2xl bg-zinc-900/70 p-3.5">
      <div className="flex gap-3">
        <span className="h-20 w-14 shrink-0 overflow-hidden rounded-xl bg-zinc-950">{i.thumb ? <img src={i.thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Film className="m-4 mt-7 h-5 w-5 text-zinc-700" aria-hidden="true" />}</span>
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-1.5 text-sm font-bold text-zinc-100"><span className="min-w-0 truncate" title={i.title}>{i.title}</span>{i.year ? <span className="shrink-0 text-xs font-normal text-zinc-400">{i.year}</span> : null}</p>
          {i.section_title && <p className="truncate text-xs text-zinc-400">{i.section_title}</p>}
          <div className="mt-1.5 flex flex-wrap gap-1">
            {i.kinds.map((k) => <span key={k} className={cx("rounded-full px-2.5 py-0.5 text-xs", KIND_CLS[k])}>{KINDS.find((x) => x[0] === k)![2]}</span>)}
          </div>
        </div>
      </div>
      <ul className="space-y-0.5 text-xs leading-5 text-zinc-300">{i.reasons.map((r, n) => <li key={n}>{r}</li>)}</ul>
      <div className="mt-auto flex flex-wrap items-center gap-1">
        <Button variant="quiet" disabled={!canAct} onClick={() => onLink(i.id)} className={cx(tb, "font-semibold tel:px-3")}><Link2 className="h-3.5 w-3.5 text-[#F27D26]" aria-hidden="true" />{un ? "Relier" : "Vérifier la liaison"}</Button>
        {onUnconfirm && <Button variant="quiet" onClick={onUnconfirm} className={cx(tb, "tel:px-3")}>Remettre à vérifier</Button>}
        <Button variant="ghost" disabled={!canAct} onClick={() => onSheet(i.id)} className={cx(tb, "rounded-full tel:px-2")}>Voir la fiche<ChevronRight className="h-3.5 w-3.5 tel:hidden" aria-hidden="true" /></Button>
      </div>
    </li>
  );
}
