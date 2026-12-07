import { useEffect, useRef, useState } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { api, type LinkResult, type SearchHit, type Show } from "../../shared/api";
import { Button, Empty, ErrorBox, Input, Loading, Select, cx, errText } from "../../shared/ui";
import { siteTypeLabel } from "../../shared/labels";

/** Résultat d'une liaison appliquée : série suivie, épisodes attendus / dans Plex / manquants, avertissements. Commun à la boîte de liaison et au volet Identification. */
export function LinkResultBody({ title, done }: { title: string; done: LinkResult }) {
  return (
    <div role="status" className="space-y-3 text-sm">
      <p className="text-zinc-200"><b className="text-zinc-50">{title}</b> suit maintenant <b className="text-[#F27D26]">{done.name}</b>{[done.year, done.network].filter(Boolean).length ? ` (${[done.year, done.network].filter(Boolean).join(" · ")})` : ""}.</p>
      <ul className="grid grid-cols-3 gap-2 text-center">
        {([["attendus", done.episodes, "text-zinc-50"], ["dans Plex", done.present, "text-[#F27D26]"], ["manquants", done.missing, done.missing ? "text-red-400" : "text-green-400"]] as const).map(([l, n, c]) => (
          <li key={l} className="rounded-xl bg-zinc-800/70 p-2"><b className={`block text-xl tabular-nums ${c}`}>{n}</b><span className="text-xs text-zinc-300">{l}</span></li>
        ))}
      </ul>
      {done.episodes === 0 && <p className="text-xs text-amber-300">Cette série n'a encore aucun épisode connu sur le site : est-ce bien celle que vous avez dans Plex ?</p>}
      {done.episodes > 0 && done.present === 0 && <p className="text-xs text-amber-300">Aucun de vos fichiers ne correspond à ses épisodes : ce n'est peut-être pas la bonne série.</p>}
      {done.alsoLinked && <p className="text-xs text-amber-300">Attention : « {done.alsoLinked} » est déjà reliée à la même série du site.</p>}
    </div>
  );
}

/**
 * Recherche d'une série sur un site de dates et choix : appliqué aussitôt.
 * `rich` (volet Identification) : recherche lancée toute seule sur le titre (différée de 300 ms, une seule par série),
 * type de chaque proposition en français, avertissement si une série d'animation de Plex n'en est pas une sur le site.
 */
export function LinkPicker({ show, rich, animation, onApplied, className }: {
  show: Show; rich?: boolean; animation?: boolean; onApplied: (r: LinkResult, h: SearchHit) => void; className?: string;
}) {
  const [service, setService] = useState("tvmaze");
  const [q, setQ] = useState(show.title);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [applying, setApplying] = useState<SearchHit | null>(null);
  const seq = useRef(0), qRef = useRef(q), lastKey = useRef(show.rating_key);
  qRef.current = q;
  const run = async (s = service, text = q) => {
    const n = ++seq.current;
    setBusy(true); setErr(null);
    try { const r = await api.search(s, text); if (n === seq.current) setHits(r); }
    catch (e) { if (n === seq.current) { setErr(errText(e)); setHits(null); } }
    finally { if (n === seq.current) setBusy(false); }
  };
  useEffect(() => {
    if (!rich) return;
    const changed = lastKey.current !== show.rating_key;
    lastKey.current = show.rating_key;
    const text = changed ? show.title : qRef.current;
    if (changed) setQ(text);
    seq.current++; setHits(null); setErr(null); setApplying(null);
    if (!text.trim()) { setBusy(false); return; }
    setBusy(true);
    const t = setTimeout(() => run(service, text), 300);
    return () => { clearTimeout(t); seq.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rich, show.rating_key, service]);
  const pick = async (h: SearchHit) => {
    if (applying) return;
    setApplying(h); setErr(null);
    try { onApplied(await api.link(show.rating_key, service === "tvmaze" ? { tvmaze_id: h.id } : service === "anilist" ? { anilist_id: h.id } : { betaseries_id: h.id }), h); }
    catch (e) { setErr(errText(e)); }
    finally { setApplying(null); }
  };
  const current = service === "tvmaze" ? show.tvmaze_id : service === "anilist" ? show.anilist_id ?? null : show.betaseries_id;
  return (
    <div className={className}>
      <form className="mb-3 flex gap-2 tel:flex-wrap tel:[&>select]:w-full" onSubmit={(e) => { e.preventDefault(); run(); }}>
        <Select aria-label="Service" value={service} onChange={(e) => { setService(e.target.value); setHits(null); }}>
          <option value="tvmaze">TVMaze</option><option value="anilist">AniList (animés)</option><option value="betaseries">BetaSeries</option>
        </Select>
        <Input className="tel:!w-auto tel:min-w-0 tel:flex-1" aria-label="Titre à rechercher" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button variant="primary" type="submit" disabled={busy || !q.trim()}>Chercher</Button>
      </form>
      {busy && <Loading />}
      {err && <ErrorBox error={err} retry={rich ? () => run() : undefined} />}
      {hits && !hits.length && <Empty>Aucun résultat.</Empty>}
      <ul className="space-y-1">
        {hits?.map((h) => {
          const isCur = current !== null && String(current) === String(h.id);
          const warn = rich && animation && service !== "anilist" && h.type && h.type.toLowerCase() !== "animation";
          return (
            <li key={h.id}>
              <button type="button" onClick={() => pick(h)} disabled={!!applying} className={cx("flex w-full items-center gap-3 p-2 text-left disabled:opacity-60 tel:min-h-11 rounded-2xl border-transparent bg-zinc-950/60 tel:px-3 hover:ring-1 hover:ring-[#F27D26]/70", rich ? "border" : "border")}>
                {h.thumb ? <img src={h.thumb} alt="" loading="lazy" className="h-12 w-8 rounded-lg object-cover" /> : <div className="h-12 w-8 rounded-lg bg-zinc-800" />}
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{h.name}</span>
                  <span className="text-xs text-zinc-400">{[h.year, h.network, rich && h.type ? siteTypeLabel(h.type) : null, h.episodes ? `${h.episodes} ép.` : null].filter(Boolean).join(" · ")}</span>
                  {warn && <span className="mt-0.5 flex items-center gap-1 text-xs text-amber-300"><TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />Pas de l'animation sur le site : « {siteTypeLabel(h.type)} »</span>}
                </span>
                {applying?.id === h.id ? <span className="flex items-center gap-1.5 text-xs text-[#F27D26]"><RefreshCw className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />Application…</span> : isCur ? <span className="rounded-full bg-violet-400/20 px-2 py-0.5 text-xs text-violet-200">Liaison actuelle</span> : rich ? <span className="shrink-0 rounded-full bg-[#F27D26]/15 px-3 py-1 text-xs font-semibold text-[#F27D26]">Choisir</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
