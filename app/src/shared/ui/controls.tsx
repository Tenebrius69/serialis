import { type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";
import { cx } from "../utils";

// ---------- Boutons et blocs ----------
export function Button({ variant = "default", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" | "danger" | "ghost" | "soft" | "quiet" }) {
  // Téléphone (< 900 px) : pilule sans cadre partout (langage de formes de l'Audit) ; l'orange plein y est réservé au choix actif (aria-pressed).
  const v = {
    default: "bg-zinc-800/80 text-zinc-200 hover:bg-zinc-800 hover:text-[#F27D26]",
    primary: cx("bg-[#F27D26] text-zinc-950 font-semibold hover:bg-[#ff9444]", !p["aria-pressed"] && "!bg-[#F27D26]/15 !text-[#F27D26] hover:!bg-[#F27D26]/25"),
    danger: "bg-red-500/15 text-red-300 hover:bg-red-500/25",
    ghost: "text-zinc-400 hover:text-[#F27D26]",
    soft: "bg-[#F27D26]/15 px-4 text-[#F27D26] font-semibold hover:bg-[#F27D26]/25",
    quiet: "bg-zinc-800/80 px-4 text-zinc-200 hover:bg-zinc-800 hover:text-[#F27D26]",
  }[variant];
  return <button type="button" {...p} className={cx("inline-flex items-center gap-1.5 rounded-full border border-transparent px-3 py-1.5 text-xs transition-colors tel:min-h-11 tel:min-w-11 tel:justify-center disabled:opacity-40 disabled:pointer-events-none", v, className)} />;
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) =>
  <input {...p} className={cx("w-full rounded-full border border-transparent bg-zinc-800/80 px-4 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-400 tel:min-h-11", p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) =>
  <select {...p} className={cx("rounded-full border border-transparent bg-zinc-800/80 py-1.5 pl-4 pr-2 text-xs text-zinc-100 tel:min-h-11", p.className)} />;
export const Badge = ({ children, tone = "zinc", className }: { children: ReactNode; tone?: "zinc" | "orange" | "green" | "red"; className?: string }) => {
  const t = { zinc: "bg-zinc-800 text-zinc-300", orange: "bg-[#F27D26]/20 text-[#F27D26]", green: "bg-emerald-900/50 text-emerald-400", red: "bg-red-900/50 text-red-400" }[tone];
  return <span className={cx("whitespace-nowrap rounded-full px-2 py-0.5 text-xs", t, className)}>{children}</span>;
};

