import { useState } from "react";
import { Check, Clock, Minus, Unlink, X } from "lucide-react";
import type { AuditShow } from "../../shared/api";
import { plural } from "../../shared/labels";
import { cx } from "../../shared/ui";

/** État d'une saison. « date inconnue » : aucun épisode daté alors qu'une saison plus récente est déjà sortie. */
export type SeasonState = "complete" | "ongoing" | "partial" | "missing" | "planned" | "unknown" | "plexonly";
export interface SeasonInfo { n: number; total: number; have: number; missing: number; future: number; state: SeasonState }

export function seasonsOf(a: AuditShow): SeasonInfo[] {
  const l = a.seasons.map(({ season, episodes }) => {
    const eps = new Map<number, { out: boolean; have: boolean }>();
    for (const e of episodes) {
      const o = eps.get(e.number);
      eps.set(e.number, { out: !!o?.out || e.isAired || e.isDownloaded, have: !!o?.have || e.isDownloaded });
    }
    const v = [...eps.values()], have = v.filter((e) => e.have).length, out = v.filter((e) => e.out).length;
    return { n: season, total: v.length, have, missing: out - have, future: v.length - out, out };
  }).filter((s) => s.total > 0);
  const last = Math.max(0, ...l.filter((s) => s.out > 0).map((s) => s.n));
  const known = new Set(l.map((s) => s.n));
  const base = l.map(({ out, ...s }): SeasonInfo => ({
    ...s,
    state: out === 0 ? (s.n < last ? "unknown" : "planned") : s.have === 0 ? "missing" : s.missing > 0 ? "partial" : s.future > 0 ? "ongoing" : "complete",
  }));
  const only = (a.plexOnlySeasons ?? []).filter((p) => !known.has(p.season) && p.files > 0).map((p): SeasonInfo => ({ n: p.season, total: p.files, have: p.files, missing: 0, future: 0, state: "plexonly" }));
  return [...base, ...only].sort((x, y) => x.n - y.n);
}

const ST: Record<SeasonState, { ring: string; text: string; dot: string; one: string }> = {
  complete: { ring: "#22c55e", text: "text-green-400", dot: "bg-green-500", one: "complète" },
  ongoing: { ring: "#38bdf8", text: "text-sky-300", dot: "bg-sky-400", one: "en cours, à jour" },
  partial: { ring: "#F27D26", text: "text-[#F27D26]", dot: "bg-[#F27D26]", one: "incomplète" },
  missing: { ring: "#ef4444", text: "text-red-400", dot: "bg-red-500", one: "manquante" },
  planned: { ring: "#a1a1aa", text: "text-zinc-300", dot: "bg-zinc-400", one: "prévue" },
  unknown: { ring: "#a1a1aa", text: "text-zinc-400", dot: "bg-zinc-600", one: "sans date" },
  plexonly: { ring: "#a78bfa", text: "text-violet-400", dot: "bg-violet-400", one: "hors du site de dates" },
};
const ORDER: SeasonState[] = ["complete", "ongoing", "partial", "missing", "planned", "unknown", "plexonly"];
const MARK = { complete: Check, ongoing: Clock, partial: Minus, missing: X, plexonly: Unlink } as const;
const DASH = { planned: "7 4", unknown: "2 5" };
const nameOf = (n: number) => (n === 0 ? "Épisodes spéciaux" : `Saison ${n}`);

function sentence(s: SeasonInfo): string {
  const ep = (n: number) => plural(n, "épisode");
  if (s.state === "plexonly") return `${nameOf(s.n)} : ${plural(s.total, "fichier")} dans Plex, ${s.n === 0 ? "inconnus" : "inconnue"} du site de dates.`;
  if (s.state === "planned") return `${nameOf(s.n)} : prévue, pas encore diffusée (${ep(s.total)} ${s.total > 1 ? "annoncés" : "annoncé"}).`;
  if (s.state === "unknown") return `${nameOf(s.n)} : dates de diffusion inconnues (${ep(s.total)}), rien dans Plex.`;
  const p = [`${s.have} sur ${ep(s.total)} dans Plex`];
  if (s.missing) p.push(plural(s.missing, "manquant"));
  if (s.future) p.push(`${s.future} à venir`);
  return `${nameOf(s.n)} (${ST[s.state].one}) : ${p.join(", ")}.`;
}

const R = 18, C = 2 * Math.PI * R;
/** Une bulle par saison : anneau rempli selon les épisodes présents, couleur ET pictogramme selon l'état. Toucher une bulle donne le détail. */
export function SeasonBubbles({ audit }: { audit: AuditShow }) {
  const l = seasonsOf(audit);
  const [sel, setSel] = useState<number | null>(null);
  const cur = l.find((s) => s.n === sel);
  if (!l.length) return <p className="text-xs text-zinc-400">Aucune saison connue pour l'instant.</p>;
  return (
    <div>
      <ul className="flex flex-wrap gap-1.5">
        {l.map((s) => {
          const c = ST[s.state], empty = s.have === 0, dashed = s.state === "planned" || s.state === "unknown", M = MARK[s.state as keyof typeof MARK];
          return (
            <li key={s.n}>
              <button type="button" aria-pressed={sel === s.n} aria-label={sentence(s)} title={sentence(s)} onClick={() => setSel(sel === s.n ? null : s.n)}
                className={cx("relative flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", sel === s.n ? "bg-zinc-800" : "hover:bg-zinc-800/60")}>
                <svg viewBox="0 0 44 44" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
                  <circle cx="22" cy="22" r={R} fill="none" stroke={empty ? c.ring : "#3f3f46"} strokeWidth={empty ? 2 : 4} strokeDasharray={dashed ? DASH[s.state as "planned" | "unknown"] : undefined} />
                  {!empty && <circle cx="22" cy="22" r={R} fill="none" stroke={c.ring} strokeWidth="4" strokeDasharray={`${(s.have / s.total) * C} ${C}`} />}
                </svg>
                <span className={cx("relative text-xs font-bold tabular-nums", c.text)} aria-hidden="true">{s.n === 0 ? "SP" : s.n}</span>
                {M && <span aria-hidden="true" className={cx("absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full text-zinc-950 ring-2 ring-zinc-950", c.dot)}><M className="h-2.5 w-2.5" strokeWidth={4} /></span>}
              </button>
            </li>
          );
        })}
      </ul>
      <p aria-live="polite" className="mt-2 min-h-5 text-xs text-zinc-200">{cur ? sentence(cur) : <span className="text-zinc-400">Touchez une bulle pour le détail.</span>}</p>
    </div>
  );
}

const HELP: Record<SeasonState, string> = {
  complete: "tous les épisodes sont dans Plex",
  ongoing: "tout ce qui est sorti est dans Plex, la suite arrive",
  partial: "il manque des épisodes déjà sortis",
  missing: "aucun épisode dans Plex",
  planned: "pas encore diffusée",
  unknown: "dates de diffusion inconnues",
  plexonly: "fichiers dans Plex, mais saison inconnue du site de dates",
};
/** Code couleur des bulles, dans l'aide « i » de la carte : mêmes cercles et pictogrammes que les vraies bulles. */
export const SeasonLegend = () => (
  <>
    <p>Une bulle par saison. L'anneau se remplit selon les épisodes présents dans Plex.</p>
    <ul className="mt-2 space-y-1.5">
      {ORDER.map((k) => {
        const c = ST[k], empty = k === "missing" || k === "planned" || k === "unknown", dashed = k === "planned" || k === "unknown", M = MARK[k as keyof typeof MARK];
        return (
          <li key={k} className="flex items-center gap-2.5">
            <span aria-hidden="true" className="relative h-7 w-7 shrink-0">
              <svg viewBox="0 0 44 44" className="absolute inset-0 h-full w-full -rotate-90">
                <circle cx="22" cy="22" r={R} fill="none" stroke={empty ? c.ring : "#52525b"} strokeWidth={empty ? 3 : 6} strokeDasharray={dashed ? DASH[k as "planned" | "unknown"] : undefined} />
                {!empty && <circle cx="22" cy="22" r={R} fill="none" stroke={c.ring} strokeWidth="6" strokeDasharray={`${(k === "complete" || k === "plexonly" ? 1 : 0.6) * C} ${C}`} />}
              </svg>
              {M && <span className={cx("absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full text-zinc-950", c.dot)}><M className="h-2.5 w-2.5" strokeWidth={4} /></span>}
            </span>
            <span className="min-w-0"><b className={c.text}>{c.one.charAt(0).toUpperCase() + c.one.slice(1)}</b> : {HELP[k]}</span>
          </li>
        );
      })}
    </ul>
    <p className="mt-2"><b className="text-zinc-100">SP</b> : épisodes spéciaux.</p>
  </>
);
