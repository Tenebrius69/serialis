import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Film } from "lucide-react";
import type { IdentItem, Show } from "../../shared/api";
import { cx, loadLS, saveLS } from "../../shared/ui";
import { KINDS, KIND_CLS } from "./IdentPane";
import { IdentDetailPane } from "./IdentDetailPane";
import { plural } from "../../shared/labels";

const KEY = "psp.ident.split", DEF = 380, MIN_L = 260, MIN_R = 420, HANDLE = 12, STEP = 24, PAGE = 120;
const SHORT: Record<string, string> = { unlinked: "Non reliée", numbering: "Numérotation", doubtful: "Douteuse" };

/** Hauteur disponible sous le bandeau, dans la couche défilante de la page : les deux colonnes défilent seules, la page ne défile pas. */
function useFitHeight(ref: React.RefObject<HTMLElement | null>, head: React.RefObject<HTMLElement | null>) {
  const [h, setH] = useState(520);
  useLayoutEffect(() => {
    const el = ref.current, sc = el?.closest<HTMLElement>(".overflow-auto");
    if (!el || !sc) return;
    const calc = () => setH(Math.max(360, Math.floor(sc.clientHeight - (el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop) - 24)));
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(sc);
    if (head.current) ro.observe(head.current); // « Relier automatiquement » affiche un résultat : la hauteur restante change
    window.addEventListener("resize", calc);
    const raf = requestAnimationFrame(calc);
    return () => { ro.disconnect(); window.removeEventListener("resize", calc); cancelAnimationFrame(raf); };
  }, [ref, head]);
  return h;
}

/** Volet Identification sur PC : liste à gauche, détail à droite, séparation déplaçable (souris et clavier, largeur mémorisée). */
export function IdentSplit({ head, list, confirmedMode, empty, canAct, meta, onSheet, onLinked, onConfirm }: {
  head: ReactNode; list: IdentItem[]; confirmedMode: boolean; empty: ReactNode; canAct: boolean; meta: Map<number, Show>;
  onSheet: (id: number) => void; onLinked: (id: number) => void; onConfirm: (id: number, ok: boolean) => Promise<boolean>;
}) {
  const root = useRef<HTMLDivElement>(null), left = useRef<HTMLDivElement>(null), sep = useRef<HTMLDivElement>(null), lbox = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const height = useFitHeight(root, headRef);
  const [w, setW] = useState(() => { const v = loadLS<unknown>(KEY, DEF); return typeof v === "number" && isFinite(v) ? v : DEF; });
  const [cw, setCw] = useState(0);
  useLayoutEffect(() => {
    const el = root.current; if (!el) return;
    const ro = new ResizeObserver(() => setCw(el.clientWidth)); ro.observe(el); setCw(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const max = Math.max(MIN_L, cw - HANDLE - MIN_R);
  const clamp = useCallback((v: number) => Math.min(max, Math.max(MIN_L, Math.round(v))), [max]);
  const eff = cw ? clamp(w) : w;
  const drag = useRef<{ x: number; w: number; cur: number } | null>(null);
  const commit = (v: number) => { const c = clamp(v); setW(c); saveLS(KEY, c); };
  const live = (v: number) => { if (left.current) left.current.style.width = `${v}px`; sep.current?.setAttribute("aria-valuenow", String(v)); };
  const endDrag = () => { const d = drag.current; if (!d) return; drag.current = null; document.body.style.userSelect = ""; document.body.style.cursor = ""; commit(d.cur); };

  // Sélection et pastille « résultat affiché sur place » : la série liée peut quitter la liste, on la garde jusqu'à « Suivante ».
  const [pin, setPin] = useState<{ item: IdentItem; idx: number } | null>(null);
  const rows = useMemo(() => {
    if (!pin || list.some((i) => i.id === pin.item.id)) return list;
    const c = list.slice(); c.splice(Math.min(pin.idx, c.length), 0, pin.item); return c;
  }, [list, pin]);
  const [sel, setSel] = useState<number | null>(null);
  const idxRef = useRef(0);
  const selIdx = sel === null ? -1 : rows.findIndex((i) => i.id === sel);
  if (selIdx >= 0) idxRef.current = selIdx;
  useEffect(() => {
    if (!rows.length) { if (sel !== null) setSel(null); return; }
    if (selIdx < 0) setSel(rows[Math.min(idxRef.current, rows.length - 1)].id);
  }, [rows, selIdx, sel]);
  const cur = selIdx >= 0 ? rows[selIdx] : undefined;
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => { setLimit(PAGE); }, [confirmedMode]);
  const go = (i: number) => {
    const n = Math.max(0, Math.min(rows.length - 1, i));
    if (!rows[n]) return;
    if (pin && rows[n].id !== pin.item.id) setPin(null);
    setSel(rows[n].id); if (n >= limit) setLimit(n + PAGE);
    requestAnimationFrame(() => document.getElementById(`ident-opt-${rows[n].id}`)?.scrollIntoView({ block: "nearest" }));
  };
  const next = selIdx >= 0 && selIdx < rows.length - 1 ? () => go(selIdx + 1) : null;
  const key = (e: React.KeyboardEvent) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (d) { e.preventDefault(); go(selIdx < 0 ? 0 : selIdx + d); }
    else if (e.key === "Home") { e.preventDefault(); go(0); }
    else if (e.key === "End") { e.preventDefault(); go(rows.length - 1); }
  };
  const confirmCur = async (ok: boolean) => {
    if (!cur) return;
    const i = selIdx, id = cur.id;
    if (await onConfirm(id, ok)) { const n = rows[i + 1] ?? rows[i - 1]; if (n) setSel(n.id); }
  };

  return (
    <>
    <div ref={headRef} className="pb-3">{head}</div>
    <div ref={root} style={{ height }} className="relative flex min-w-0 overflow-hidden">
      <div ref={left} style={{ width: eff }} className="flex min-w-0 shrink-0 flex-col">
        {!rows.length ? <div className="min-h-0 flex-1 overflow-y-auto">{empty}</div> : (
          <>
            <p className="sr-only" id="ident-list-help">Flèches haut et bas pour changer de série.</p>
            <div ref={lbox} role="listbox" tabIndex={0} aria-label="Séries à identifier" aria-describedby="ident-list-help" aria-activedescendant={cur ? `ident-opt-${cur.id}` : undefined} onKeyDown={key}
              className="psp-defile min-h-0 flex-1 space-y-1 overflow-y-auto rounded-2xl pr-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">
              {rows.slice(0, limit).map((i) => {
                const on = i.id === sel;
                return (
                  <div key={i.id} id={`ident-opt-${i.id}`} role="option" aria-selected={on} onClick={() => { go(rows.indexOf(i)); lbox.current?.focus({ preventScroll: true }); }}
                    className={cx("flex cursor-pointer items-center gap-2.5 rounded-xl p-2 transition-colors duration-150 motion-reduce:transition-none", on ? "bg-[#F27D26]/15 ring-1 ring-[#F27D26]/60" : "bg-zinc-900/70 hover:bg-zinc-800/80")}>
                    <span className="h-12 w-8 shrink-0 overflow-hidden rounded-md bg-zinc-950">{i.thumb ? <img src={i.thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Film className="m-1.5 mt-3.5 h-4 w-4 text-zinc-700" aria-hidden="true" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className={cx("flex items-baseline gap-1.5 text-sm", on ? "font-bold text-zinc-50" : "font-semibold text-zinc-100")}><span className="min-w-0 truncate" title={i.title}>{i.title}</span>{i.year ? <span className="shrink-0 text-xs font-normal text-zinc-400">{i.year}</span> : null}</span>
                      <span className="mt-0.5 flex flex-wrap gap-1">
                        {i.kinds.map((k) => <span key={k} title={KINDS.find((x) => x[0] === k)![2]} className={cx("rounded-full px-2 text-xs", KIND_CLS[k])}>{SHORT[k]}</span>)}
                        {confirmedMode && <span className="rounded-full bg-zinc-800 px-2 text-xs text-zinc-200">Confirmée</span>}
                      </span>
                    </span>
                  </div>
                );
              })}
              {rows.length > limit && <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="mx-auto my-2 block rounded-full bg-zinc-800/80 px-4 py-1.5 text-xs text-zinc-200 hover:text-[#F27D26]">Afficher plus ({plural(rows.length - limit, "restante")})</button>}
            </div>
          </>
        )}
      </div>
      <div ref={sep} role="separator" aria-orientation="vertical" aria-label="Largeur de la liste des séries" aria-valuenow={eff} aria-valuemin={MIN_L} aria-valuemax={max} tabIndex={0} title="Glisser pour agrandir ou réduire la liste (double-clic : largeur d'origine)"
        style={{ width: HANDLE, touchAction: "none" }}
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, w: eff, cur: eff }; document.body.style.userSelect = "none"; document.body.style.cursor = "col-resize"; e.preventDefault(); }}
        onPointerMove={(e) => { const d = drag.current; if (!d) return; d.cur = clamp(d.w + e.clientX - d.x); live(d.cur); }}
        onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
        onDoubleClick={() => commit(DEF)}
        onKeyDown={(e) => {
          const v = e.key === "ArrowLeft" ? eff - STEP : e.key === "ArrowRight" ? eff + STEP : e.key === "Home" ? MIN_L : e.key === "End" ? max : null;
          if (v === null) return;
          e.preventDefault(); e.stopPropagation(); commit(v);
        }}
        className="group relative shrink-0 cursor-col-resize outline-none">
        <span aria-hidden="true" className="absolute inset-y-2 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-zinc-700 transition-colors group-hover:bg-[#F27D26] group-focus-visible:bg-[#F27D26] group-active:bg-[#F27D26] motion-reduce:transition-none" />
      </div>
      <div className="psp-defile min-w-0 flex-1 overflow-y-auto pl-1 pr-1">
        {cur ? <IdentDetailPane key={cur.id} item={cur} show={meta.get(cur.id)} confirmed={confirmedMode} canAct={canAct} onSheet={onSheet} onNext={next}
          onApplied={(id) => { setPin({ item: cur, idx: selIdx }); onLinked(id); }} onConfirm={confirmCur} />
          : <p className="px-4 py-10 text-center text-sm text-zinc-400">Aucune série à afficher.</p>}
      </div>
    </div>
    </>
  );
}
