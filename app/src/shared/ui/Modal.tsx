import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cx } from "../utils";
import { useBackClose } from "../hooks/useBackClose";

export function Modal({ title, onClose, children, header, footer, form, wide }: { title: string; onClose: () => void; children: ReactNode; header?: ReactNode; footer?: ReactNode; form?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useBackClose(onClose);
  const drag = useRef<number | null>(null);
  const grab = (e: React.TouchEvent) => {
    if (!form || !window.matchMedia("(max-width: 699px)").matches || !ref.current) return;
    if (e.touches[0].clientY - ref.current.getBoundingClientRect().top < 64) drag.current = e.touches[0].clientY;
  };
  const move = (e: React.TouchEvent) => {
    if (drag.current === null || !ref.current) return;
    const dy = Math.max(0, e.touches[0].clientY - drag.current);
    ref.current.style.transform = `translateY(${dy}px)`; ref.current.style.transition = "none";
  };
  const drop = (e: React.TouchEvent) => {
    if (drag.current === null || !ref.current) return;
    const dy = e.changedTouches[0].clientY - drag.current;
    drag.current = null;
    ref.current.style.transition = "transform 0.15s"; ref.current.style.transform = "";
    if (dy > 90) close.current();
  };
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current(); return; }
      if (e.key !== "Tab" || !ref.current) return;
      const el = [...ref.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex='-1'])")].filter((x) => x.offsetParent !== null);
      if (!el.length) return;
      const first = el[0], last = el[el.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); prev?.focus?.(); };
  }, []);
  return (
    <div className={cx("fixed inset-0 z-50 flex bg-black/70", form ? "items-center justify-center p-4 max-[699px]:items-end max-[699px]:p-0 [@media(max-height:500px)]:items-stretch [@media(max-height:500px)]:p-0" : "items-center justify-center p-4")} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onTouchStart={grab} onTouchMove={move} onTouchEnd={drop}
        className={form
          ? cx("psp-sheet outline-none flex max-h-[90dvh] w-full flex-col rounded-3xl bg-zinc-900 shadow-xl max-[699px]:max-h-[92dvh] max-[699px]:max-w-none max-[699px]:rounded-b-none [@media(max-height:500px)]:max-h-none [@media(max-height:500px)]:max-w-none [@media(max-height:500px)]:rounded-none", wide ? "max-w-6xl min-[700px]:min-h-[min(680px,88dvh)]" : "max-w-4xl")
          : "max-h-[90vh] w-full max-w-lg overflow-auto outline-none rounded-3xl bg-zinc-900 p-5 shadow-xl"}>
        {form && <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-zinc-700 min-[700px]:hidden [@media(max-height:500px)]:hidden" />}
        {header ?? (
          <div className={cx("flex items-center justify-between", form ? "p-4 pb-1 [@media(max-height:500px)]:px-4 [@media(max-height:500px)]:py-1" : "mb-3")}>
            <h2 className="font-bold text-[#F27D26]">{title}</h2>
            <button type="button" aria-label="Fermer" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-800/80 text-zinc-300 hover:text-[#F27D26] tel:h-11 tel:w-11"><X className="h-4 w-4" /></button>
          </div>
        )}
        {form ? <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [@media(max-height:500px)]:pt-1 border-b-[16px] border-transparent max-[699px]:border-b-0 [@media(max-height:500px)]:border-b-0">{children}</div> : children}
        {footer}
      </div>
    </div>
  );
}
