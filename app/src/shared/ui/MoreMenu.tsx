import { ECRAN_TEL } from "../../shared/ecran";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, MoreHorizontal } from "lucide-react";
import { cx } from "../utils";
import { useBackClose } from "../hooks/useBackClose";
import { Info } from "./Info";

// ---------- Menu « ⋯ » (actions secondaires) ----------
export interface MenuItem { label: string; title?: string; info?: ReactNode; onSelect: () => void; disabled?: boolean; icon?: ReactNode }
export function MoreMenu({ items, label = "Plus d'actions", className, trigger, actif }: { items: MenuItem[]; label?: string; className?: string; trigger?: ReactNode; actif?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  // Téléphone : le menu s'ouvre au centre de l'écran, un peu bas, sous le pouce (comme les menus de la barre du bas).
  const centre = typeof window !== "undefined" && window.matchMedia(ECRAN_TEL).matches;
  useBackClose(() => setOpen(false), open && centre);
  const els = () => [...(liste.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not([disabled])") ?? [])];
  useEffect(() => {
    if (!open) return;
    els()[0]?.focus();
    const away = (e: MouseEvent) => { const n = e.target as Node; if (!root.current?.contains(n) && !liste.current?.contains(n)) setOpen(false); };
    // Échap ferme aussi quand le focus a quitté le menu (toucher ailleurs sur téléphone).
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    const l = els(), i = l.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); l[(i + 1) % l.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); l[(i - 1 + l.length) % l.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); l[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); l[l.length - 1]?.focus(); }
    else if (e.key === "Tab") setOpen(false);
  };
  return (
    <div ref={root} className={cx("relative", className)} onKeyDown={onKey}>
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} aria-label={trigger && actif ? `${actif}, ${label}` : label} title={label} onClick={() => setOpen((o) => !o)}
        className={cx("inline-flex h-8 items-center justify-center rounded-full bg-zinc-800/80 text-zinc-300 transition-colors hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26] tel:h-11", trigger ? "gap-1.5 px-3.5 text-xs" : "w-8 tel:w-11")}>
        {trigger ?? <MoreHorizontal className="h-4 w-4" />}
      </button>
      {open && (() => { const menu = (
        <div ref={liste} role="menu" aria-label={label} onKeyDown={centre ? onKey : undefined}
          className={centre ? "psp-tabmenu fixed z-[61] w-[min(18rem,calc(100vw-2rem))] rounded-3xl bg-zinc-800 p-1.5 shadow-2xl shadow-black" : "absolute right-0 top-full z-50 mt-1 min-w-56 rounded-3xl bg-zinc-900 p-2 shadow-2xl shadow-black"}
          style={centre ? { bottom: "calc(var(--psp-bar, 0px) + 14dvh)", left: "50%", transform: "translateX(-50%)" } : undefined}>
          {items.map((it) => (
            <div key={it.label} className="flex items-center">
              <button type="button" role="menuitem" tabIndex={-1} aria-current={actif === it.label ? "true" : undefined} disabled={it.disabled} title={it.title}
                onClick={() => { setOpen(false); btn.current?.focus(); it.onSelect(); }}
                className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-2xl px-3 py-1.5 tel:min-h-11 text-left text-xs text-zinc-200 hover:bg-zinc-800 hover:text-[#F27D26] focus-visible:bg-zinc-800 focus-visible:text-[#F27D26] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40">
                {it.icon}{it.label}{actif === it.label && <Check className="ml-auto h-3.5 w-3.5 text-[#F27D26]" aria-hidden="true" />}
              </button>
              {it.info && <span className="px-2"><Info sujet={it.label}>{it.info}</Info></span>}
            </div>
          ))}
        </div>
      ); return centre ? createPortal(<><div className="fixed inset-0 z-[60] bg-black/45" aria-hidden="true" onMouseDown={() => setOpen(false)} />{menu}</>, document.body) : menu; })()}
    </div>
  );
}
