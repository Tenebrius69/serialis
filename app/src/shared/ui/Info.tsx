import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info as InfoIcon } from "lucide-react";
import { cx } from "../utils";

// ---------- Info : petit « i » d'aide contextuelle ----------
let infoOuvert: (() => void) | null = null;
/** Rond « i » : popover d'aide (clic, Entrée, Espace, survol ou focus clavier). Un seul ouvert à la fois ; Échap rend le focus. */
export function Info({ sujet, children, className }: { sujet: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; arrow: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(0);
  const parSurvol = useRef(false);
  const id = useId();
  const fermer = useCallback(() => { setOpen(false); if (infoOuvert === fermer) infoOuvert = null; }, []);
  const ouvrir = useCallback(() => { window.clearTimeout(timer.current); if (infoOuvert && infoOuvert !== fermer) infoOuvert(); infoOuvert = fermer; setOpen(true); }, [fermer]);
  useLayoutEffect(() => {
    if (!open || !btn.current || !pop.current) return;
    const r = btn.current.getBoundingClientRect(), w = pop.current.offsetWidth, h = pop.current.offsetHeight, m = 8;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const left = Math.max(m, Math.min(vw - w - m, r.left + r.width / 2 - w / 2));
    const up = vh - r.bottom - 6 < h + m && r.top > vh - r.bottom;
    const top = up ? Math.max(m, r.top - h - 6) : Math.min(vh - h - m, r.bottom + 6);
    setPos({ left, top, up, arrow: Math.max(10, Math.min(w - 10, r.left + r.width / 2 - left)) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { const t = e.target as Node; if (!btn.current?.contains(t) && !pop.current?.contains(t)) fermer(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); fermer(); btn.current?.focus(); } };
    const bouge = () => fermer();
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc, true);
    window.addEventListener("resize", bouge); window.addEventListener("scroll", bouge, true);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc, true); window.removeEventListener("resize", bouge); window.removeEventListener("scroll", bouge, true); };
  }, [open, fermer]);
  useEffect(() => () => { window.clearTimeout(timer.current); if (infoOuvert === fermer) infoOuvert = null; }, [fermer]);
  const survol = (e: React.PointerEvent) => e.pointerType === "mouse";
  const tard = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(fermer, 150); };
  return (
    <>
      <button ref={btn} type="button" aria-label={`Aide : ${sujet}`} aria-expanded={open} aria-describedby={open ? id : undefined}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (parSurvol.current && open) { parSurvol.current = false; return; } open ? fermer() : ouvrir(); }}
        onPointerEnter={(e) => { if (survol(e)) { parSurvol.current = !open; ouvrir(); } }} onPointerLeave={(e) => { if (survol(e)) tard(); }}
        onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) ouvrir(); }}
        onBlur={(e) => { if (!pop.current?.contains(e.relatedTarget as Node)) fermer(); }}
        onKeyDown={(e) => { if (e.key === "Tab") fermer(); }}
        className={cx("relative inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full align-middle text-zinc-400 transition-colors after:absolute after:-inset-1 after:content-[''] max-[699px]:after:-inset-3.5 hover:text-[#F27D26] focus-visible:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#F27D26]", open && "text-[#F27D26]", className)}>
        <InfoIcon className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && createPortal(
        <div ref={pop} id={id} role="tooltip" onPointerEnter={(e) => { if (survol(e)) window.clearTimeout(timer.current); }} onPointerLeave={(e) => { if (survol(e)) tard(); }}
          style={{ position: "fixed", left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}
          className="psp-info z-[70] w-[min(260px,calc(100vw-16px))] rounded-2xl bg-zinc-800 px-4 py-3 text-left text-[13px] font-normal normal-case leading-relaxed tracking-normal text-zinc-300 shadow-xl shadow-black/60">
          {children}
          {pos && <span aria-hidden="true" style={{ left: pos.arrow - 4 }} className={cx("absolute h-2 w-2 rotate-45 bg-zinc-800", pos.up ? "-bottom-1" : "-top-1")} />}
        </div>, document.body)}
    </>
  );
}
