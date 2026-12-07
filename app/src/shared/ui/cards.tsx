import { type ReactNode } from "react";
import { Loader2, AlertTriangle, Inbox } from "lucide-react";
import { cx } from "../utils";
import { Button } from "./controls";

export const Card = ({ children, className }: { children: ReactNode; className?: string }) =>
  <div className={cx("min-w-0 rounded-3xl bg-zinc-900/70 p-4", className)}>{children}</div>;
export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-lg font-bold text-[#F27D26]">{title}</h1>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
export const Loading = ({ label = "Chargement…" }: { label?: string }) =>
  <div role="status" className="flex items-center gap-2 py-8 text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" />{label}</div>;
export const ErrorBox = ({ error, retry }: { error: string; retry?: () => void }) => (
  <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-red-950/40 px-4 py-3 text-red-300">
    <AlertTriangle className="h-4 w-4 shrink-0" /><span className="flex-1">{error}</span>
    {retry && <Button onClick={retry}>Réessayer</Button>}
  </div>
);
export const Empty = ({ children }: { children: ReactNode }) =>
  <div className="flex flex-col items-center gap-2 py-12 text-center text-zinc-400"><Inbox className="h-8 w-8" />{children}</div>;

export function ProgressBar({ value, max, label }: { value: number; max: number; label?: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div>
      {label && <div className="mb-1 flex justify-between text-xs text-zinc-400"><span>{label}</span><span>{value}/{max}</span></div>}
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
        <div className="h-full rounded-full bg-[#F27D26] transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

