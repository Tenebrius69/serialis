import { lienSur } from "../../shared/lien-sur";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Film, ExternalLink, RotateCcw, TriangleAlert } from "lucide-react";
import { api, type IdentDetail, type IdentItem, type LinkResult, type Show } from "../../shared/api";
import { Button, ErrorBox, Loading, cx } from "../../shared/ui";
import { LinkPicker, LinkResultBody } from "./LinkPicker";
import { KINDS, KIND_CLS, norm } from "./IdentPane";
import { plural, siteLangLabel, siteTypeLabel, statusLabel, serviceLabel } from "../../shared/labels";

const isAnim = (t: string) => /anim/i.test(norm(t));
const nameOf = (n: number) => (n === 0 ? "Épisodes spéciaux" : `Saison ${n}`);

/** Pastille de saison : anneau rempli selon la part présente, couleur selon l'état (même esprit que les bulles de l'Audit). */
function Pastille({ n, have, total, tone, title }: { n: number; have: number; total: number; tone: "green" | "orange" | "grey" | "violet"; title: string }) {
  const R = 14, C = 2 * Math.PI * R, col = { green: "#22c55e", orange: "#F27D26", grey: "#a1a1aa", violet: "#a78bfa" }[tone];
  return (
    <li title={title} aria-label={title} className="relative flex h-10 w-10 items-center justify-center">
      <svg viewBox="0 0 36 36" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r={R} fill="none" stroke="#3f3f46" strokeWidth="3.5" />
        {have > 0 && <circle cx="18" cy="18" r={R} fill="none" stroke={col} strokeWidth="3.5" strokeDasharray={`${(Math.min(have, total) / Math.max(total, 1)) * C} ${C}`} />}
        {have === 0 && <circle cx="18" cy="18" r={R} fill="none" stroke={col} strokeWidth="1.5" strokeDasharray="3 4" />}
      </svg>
      <span aria-hidden="true" className="relative text-xs font-bold tabular-nums" style={{ color: col }}>{n === 0 ? "SP" : n}</span>
    </li>
  );
}

function Comparison({ item, d, plexAnim }: { item: IdentItem; d: IdentDetail; plexAnim: boolean }) {
  const s = d.site!;
  const plexType = d.categories.length ? d.categories.join(", ") : d.section_title ?? "—";
  const yd = d.year && s.year ? Math.abs(Number(s.year) - d.year) : 0;
  const nd = s.name ? !(norm(s.name).includes(norm(d.title)) || norm(d.title).includes(norm(s.name))) : false;
  const typeBad = plexAnim && s.service !== "anilist" && !!s.type && s.type.toLowerCase() !== "animation";
  const rows: { l: string; p: string; s: string; bad?: boolean; why?: string }[] = [
    { l: "Titre", p: d.title, s: s.name ?? "Non lu sur le site", bad: nd, why: "titres différents" },
    { l: "Année", p: d.year ? String(d.year) : "—", s: s.year ?? "—", bad: yd > 1, why: "années éloignées" },
    { l: "Chaîne", p: "—", s: s.network ?? "—" },
    { l: "Type", p: plexType, s: s.type ? siteTypeLabel(s.type) : "—", bad: typeBad, why: "rangée en animation dans Plex, pas de l'animation sur le site" },
    { l: "Langue", p: "—", s: s.language ? siteLangLabel(s.language) : "—" },
    { l: "Statut", p: "—", s: s.status ? statusLabel(s.status) : "—" },
    { l: "Épisodes", p: plural(d.plex.files, "fichier"), s: `${s.episodes} attendus · ${s.present} dans Plex · ${s.missing} manquants` },
  ];
  const offSite = d.plex.seasons.filter((x) => !x.onSite);
  const siteN = new Set(s.seasons.map((x) => x.season));
  return (
    <section aria-label="Comparaison Plex et site" className="rounded-2xl bg-zinc-900/70 p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold text-zinc-100">Plex et {serviceLabel(s.service)}</h3>
        {lienSur(s.url) && <a href={lienSur(s.url)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-[#F27D26]">Voir sur le site<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>}
      </div>
      <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 text-xs">
        <span /><b className="pb-1 text-zinc-300">Dans Plex</b><b className="pb-1 text-zinc-300">Sur le site</b>
        {rows.map((r) => (
          <div key={r.l} className="contents">
            <span className="border-t border-zinc-800 py-1.5 text-zinc-400">{r.l}</span>
            <span className="min-w-0 break-words border-t border-zinc-800 py-1.5 text-zinc-200">{r.p}</span>
            <span className={cx("min-w-0 break-words border-t border-zinc-800 py-1.5", r.bad ? "font-semibold text-amber-300" : "text-zinc-200")}>
              {r.bad && <TriangleAlert className="mr-1 inline h-3.5 w-3.5" role="img" aria-label={`Écart : ${r.why}`} />}{r.s}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-3">
        <div>
          <p className="mb-1 text-xs text-zinc-400">Saisons dans Plex</p>
          <ul className="flex flex-wrap gap-1">{d.plex.seasons.map((x) => <Pastille key={x.season} n={x.season} have={x.files} total={x.files} tone={x.onSite ? "green" : "violet"} title={`${nameOf(x.season)} : ${plural(x.files, "fichier")}${x.onSite ? "" : ", inconnue du site"}`} />)}</ul>
        </div>
        <div>
          <p className="mb-1 text-xs text-zinc-400">Saisons sur le site</p>
          <ul className="flex flex-wrap gap-1">{s.seasons.map((x) => <Pastille key={x.season} n={x.season} have={x.present} total={x.total} tone={x.present >= x.total ? "green" : x.present ? "orange" : "grey"} title={`${nameOf(x.season)} : ${x.present} sur ${plural(x.total, "épisode")} dans Plex`} />)}</ul>
        </div>
      </div>
      {offSite.length > 0 && <p className="mt-2 flex items-start gap-1.5 text-xs text-violet-200"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{offSite.length > 1 ? "Saisons" : "Saison"} {offSite.map((x) => x.season === 0 ? "spéciaux" : x.season).join(", ")} dans Plex, absente{offSite.length > 1 ? "s" : ""} du site : numérotation ou série différente ?</p>}
      {[...siteN].some((n) => !d.plex.seasons.some((p) => p.season === n)) && <p className="mt-1 text-xs text-zinc-400">Certaines saisons du site n'ont aucun fichier dans Plex.</p>}
      {s.name === null && <p className="mt-2 text-xs text-zinc-400">Le site n'a pas répondu : nom, chaîne, type et statut sont indisponibles pour l'instant.</p>}
    </section>
  );
}

/** Détail à droite du volet Identification (PC) : en-tête, actions, comparaison Plex / site, séries possibles. */
export function IdentDetailPane({ item, show, confirmed, canAct, onSheet, onApplied, onConfirm, onNext }: {
  item: IdentItem; show: Show | undefined; confirmed: boolean; canAct: boolean;
  onSheet: (id: number) => void; onApplied: (id: number) => void; onConfirm: (ok: boolean) => void; onNext: (() => void) | null;
}) {
  const un = item.kinds.includes("unlinked");
  const cache = useRef(new Map<number, IdentDetail>());
  const [d, setD] = useState<IdentDetail | null>(null);
  const [err, setErr] = useState<{ text: string; missing: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [bump, setBump] = useState(0);
  const [done, setDone] = useState<LinkResult | null>(null);
  useEffect(() => { setDone(null); }, [item.id]);
  useEffect(() => {
    setErr(null);
    if (un) { setD(null); setLoading(false); return; }
    const hit = cache.current.get(item.id);
    if (hit) { setD(hit); setLoading(false); return; }
    setD(null); setLoading(true);
    let alive = true;
    const t = setTimeout(() => {
      api.identDetail(item.id).then((r) => { cache.current.set(item.id, r); if (alive) { setD(r); setLoading(false); } })
        .catch((e) => { if (!alive) return; const st = (e as { status?: number }).status; setErr({ text: st === 404 ? "Comparaison indisponible : le serveur n'est pas encore à jour." : e instanceof Error ? e.message : String(e), missing: st === 404 }); setLoading(false); });
    }, 200);
    return () => { alive = false; clearTimeout(t); };
  }, [item.id, un, bump]);
  const plexAnim = useMemo(() => [item.section_title ?? "", ...(show?.categories ?? []), ...(d?.categories ?? [])].some(isAnim), [item, show, d]);
  const doubt = item.kinds.some((k) => k === "doubtful" || k === "numbering");
  return (
    <div className="space-y-4">
      <header className="flex gap-4 rounded-2xl bg-zinc-900/70 p-4">
        <span className="h-32 w-[5.5rem] shrink-0 overflow-hidden rounded-xl bg-zinc-950">{item.thumb ? <img src={item.thumb} alt="" className="h-full w-full object-cover" /> : <Film className="m-7 mt-12 h-6 w-6 text-zinc-700" aria-hidden="true" />}</span>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-baseline gap-2 text-base font-bold text-zinc-100"><span className="min-w-0 break-words">{item.title}</span>{item.year ? <span className="shrink-0 text-sm font-normal text-zinc-400">{item.year}</span> : null}</h2>
          {item.section_title && <p className="text-xs text-zinc-400">{item.section_title}</p>}
          <div className="mt-1.5 flex flex-wrap gap-1">
            {item.kinds.map((k) => <span key={k} className={cx("rounded-full px-2.5 py-0.5 text-xs", KIND_CLS[k])}>{KINDS.find((x) => x[0] === k)![2]}</span>)}
            {confirmed && <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs text-zinc-200">Confirmée</span>}
          </div>
          <ul className="mt-2 space-y-0.5 text-xs leading-5 text-zinc-300">{item.reasons.map((r, n) => <li key={n}>{r}</li>)}</ul>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {confirmed
              ? <Button variant="quiet" disabled={!canAct} onClick={() => onConfirm(false)} className="min-h-9"><RotateCcw className="h-3.5 w-3.5 text-[#F27D26]" aria-hidden="true" />Remettre à vérifier</Button>
              : !un && doubt && <Button variant="soft" disabled={!canAct} onClick={() => onConfirm(true)} className="min-h-9"><Check className="h-3.5 w-3.5" aria-hidden="true" />C'est la bonne série</Button>}
            <Button variant="ghost" disabled={!canAct} onClick={() => onSheet(item.id)} className="min-h-9 rounded-full">Voir la fiche<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></Button>
            {onNext && <Button variant="ghost" onClick={onNext} className="min-h-9 rounded-full">Série suivante<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></Button>}
          </div>
        </div>
      </header>
      <div className="@container"><div className={cx("grid grid-cols-1 items-start gap-4", !un && "@min-[760px]:grid-cols-2")}>
      {!un && (loading ? <Loading label="Comparaison en cours…" />
        : err ? (err.missing ? <p role="status" className="rounded-2xl bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300">{err.text}</p> : <ErrorBox error={err.text} retry={() => setBump((n) => n + 1)} />)
        : d?.site ? <Comparison item={item} d={d} plexAnim={plexAnim} />
        : d ? <p className="rounded-2xl bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300">Aucune série du site n'est reliée à celle-ci.</p> : null)}
      {un && <p className="rounded-2xl bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300">Cette série n'est reliée à aucun référentiel : choisissez-la ci-dessous.</p>}
      <section aria-label="Séries possibles" className="rounded-2xl bg-zinc-900/70 p-4">
        <h3 className="mb-2 text-sm font-bold text-zinc-100">{un ? "Séries possibles" : "Relier à une autre série"}</h3>
        {done ? (
          <div>
            <LinkResultBody title={item.title} done={done} />
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <Button onClick={() => setDone(null)} className="min-h-9">Choisir une autre série</Button>
              {onNext && <Button variant="primary" onClick={onNext} className="min-h-9">Suivante<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></Button>}
            </div>
          </div>
        ) : show ? <LinkPicker show={show} rich animation={plexAnim} onApplied={(r) => { cache.current.delete(item.id); setBump((n) => n + 1); setDone(r); onApplied(item.id); }} />
          : <p className="text-xs text-zinc-400">Chargement de la bibliothèque…</p>}
      </section>
      </div></div>
    </div>
  );
}
