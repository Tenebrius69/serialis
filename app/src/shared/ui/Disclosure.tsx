import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cx } from "../utils";

/** Bloc repliable (fermé par défaut) : divulgation progressive. */
export function Disclosure({ title, hint, action, children, defaultOpen = false, open: forced, onOpenChange, className }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; children: ReactNode; defaultOpen?: boolean; open?: boolean; onOpenChange?: (o: boolean) => void; className?: string }) {
  const [own, setOwn] = useState(defaultOpen);
  const open = forced ?? own;
  const toggle = () => { setOwn(!open); onOpenChange?.(!open); };
  return (
    <div className={cx("rounded-3xl bg-zinc-900/70 in-[[role=dialog]]:rounded-2xl in-[[role=dialog]]:bg-zinc-950/60", className)}>
      <div className="flex flex-wrap items-center">
      <button type="button" aria-expanded={open} onClick={toggle}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-3xl px-4 py-2 tel:min-h-12 text-left font-bold text-zinc-200 transition-colors hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">
        <ChevronRight className={cx("h-4 w-4 shrink-0 transition-transform", open && "rotate-90")} />{title}
        {hint && <span className="ml-auto whitespace-nowrap max-[430px]:whitespace-normal max-[430px]:text-right text-xs font-normal text-zinc-400">{hint}</span>}
      </button>
      {action && !open && <div className="ml-auto px-4 py-2 tel:w-full tel:pt-0 [&_button]:whitespace-nowrap">{action}</div>}
      </div>
      {open && <div className="p-4 pt-1">{children}</div>}
    </div>
  );
}
