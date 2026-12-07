import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Film, Play, X } from "lucide-react";
import { api, type Show, type WatchEpisode } from "../../shared/api";
import { plural } from "../../shared/labels";
import { AMIS_DISPONIBLES } from "../plex/raccord-amis";
import { Button, Empty, ErrorBox, Loading, cx, errText, useAsync, useBackClose } from "../../shared/ui";

const ROND = "inline-flex min-h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-zinc-200 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]";
const code = (e: WatchEpisode) => `S${String(e.season).padStart(2, "0")}E${String(e.number).padStart(2, "0")}`;
const minutes = (ms: number) => (ms ? `${Math.max(1, Math.round(ms / 60000))} min` : "");
const saisonNom = (n: number) => (n === 0 ? "Spéciaux" : `Saison ${n}`);

/** Vue compacte « Regarder » : la série, ses saisons, ses épisodes présents dans Plex, et la lecture dans Sérialis (aucune autre connexion). */
export function WatchPanel({ show, onClose }: { show: Show; onClose: () => void }) {
  const boite = useRef<HTMLDivElement>(null);
  const fermer = useRef(() => {}); 
  const { data, error, loading, reload } = useAsync(() => api.watchEpisodes(show.id), [show.id]);
  const eps = useMemo(() => [...(data ?? [])].sort((a, b) => (a.season || 999) - (b.season || 999) || a.number - b.number), [data]);
  const saisons = useMemo(() => [...new Set(eps.map((e) => e.season))], [eps]);
  // À l'ouverture : la saison du prochain épisode à voir (commencé, sinon premier non vu).
  const prochain = useMemo(() => eps.find((e) => e.offset > 0 && !e.watched) ?? eps.find((e) => !e.watched && e.season > 0) ?? eps[0] ?? null, [eps]);
  const [saison, setSaison] = useState<number | null>(null);
  const sel = saison ?? prochain?.season ?? saisons[0] ?? null;
  const [joue, setJoue] = useState<WatchEpisode | null>(null);
  fermer.current = () => { if (joue) setJoue(null); else onClose(); };
  useBackClose(() => fermer.current());
  const i = joue ? eps.findIndex((e) => e.key === joue.key) : -1;

  useLayoutEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    const autres = [...document.body.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e !== boite.current && !e.inert);
    autres.forEach((e) => { e.inert = true; });
    boite.current?.querySelector<HTMLElement>("button")?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) { e.stopPropagation(); e.preventDefault(); fermer.current(); }
      else if (boite.current?.contains(e.target as Node)) e.stopPropagation();
    };
    window.addEventListener("keydown", k, true);
    return () => { window.removeEventListener("keydown", k, true); autres.forEach((e) => { e.inert = false; }); avant?.focus?.({ preventScroll: true }); };
  }, []);
  // Retour d'Android : de la vidéo vers la liste, puis de la liste vers la fiche.
  useEffect(() => {
    let w: { destroy: () => void; onclose: (() => void) | null } | null = null;
    try { const CW = (window as unknown as { CloseWatcher?: new () => { destroy: () => void; onclose: (() => void) | null } }).CloseWatcher; if (CW) { w = new CW(); w.onclose = () => fermer.current(); } } catch { /* non pris en charge */ }
    return () => { try { w?.destroy(); } catch { /* déjà détruit */ } };
  }, [!!joue]); // eslint-disable-line react-hooks/exhaustive-deps

  return createPortal(
    <div ref={boite} role="dialog" aria-modal="true" aria-label={`Regarder ${show.title}`} className="fixed inset-0 z-[80] flex flex-col bg-zinc-950 text-zinc-100" style={{ paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div className="flex shrink-0 items-center gap-2 px-2 py-1.5">
        <button type="button" onClick={() => fermer.current()} aria-label={joue ? "Retour aux épisodes" : "Fermer"} className={ROND}>{joue ? <ArrowLeft className="h-5 w-5" /> : <X className="h-5 w-5" />}</button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-bold text-[#F27D26]">{show.title}</h2>
          {joue && <p className="truncate text-xs text-zinc-400">{code(joue)} · {joue.title}</p>}
        </div>
        {joue && <>
          <button type="button" disabled={i <= 0} onClick={() => setJoue(eps[i - 1])} aria-label="Épisode précédent" className={cx(ROND, "disabled:opacity-40")}><ChevronLeft className="h-5 w-5" /></button>
          <button type="button" disabled={i < 0 || i >= eps.length - 1} onClick={() => setJoue(eps[i + 1])} aria-label="Épisode suivant" className={cx(ROND, "disabled:opacity-40")}><ChevronRight className="h-5 w-5" /></button>
        </>}
      </div>
      {joue ? <Lecteur key={joue.key} show={show} ep={joue} onEnd={() => { if (i >= 0 && i < eps.length - 1) setJoue(eps[i + 1]); else setJoue(null); }} /> : (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
          <div className="mx-auto max-w-3xl">
            {loading && !data && <Loading label="Lecture des épisodes dans Plex…" />}
            {error && <ErrorBox error={error} retry={reload} />}
            {AMIS_DISPONIBLES && error && /Lecture non autoris/.test(error) && <p className="mt-2 text-xs text-zinc-300">Activez « Lecture autorisée » pour ce serveur dans <a href="#tools" onClick={onClose} className="text-[#F27D26] underline">Outils, Serveurs partagés avec moi</a>.</p>}
            {data && !eps.length && <Empty>Aucun épisode de cette série dans Plex.</Empty>}
            {!!eps.length && (
              <>
                <div className="mb-4 flex gap-4 pt-1">
                  <div className="aspect-[2/3] w-24 shrink-0 overflow-hidden rounded-xl bg-zinc-900 min-[700px]:w-32">{show.thumb ? <img src={show.thumb} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-zinc-700"><Film className="h-8 w-8" /></div>}</div>
                  <div className="min-w-0 flex-1 space-y-2">
                    {show.summary && <p className="line-clamp-4 text-xs leading-relaxed text-zinc-300">{show.summary}</p>}
                    {prochain && <Button variant="primary" onClick={() => setJoue(prochain)} className="min-h-11"><Play className="h-4 w-4" />{prochain.offset > 0 ? "Reprendre" : "Lire"} {code(prochain)}</Button>}
                  </div>
                </div>
                <div role="tablist" aria-label="Saisons" className="psp-defile -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
                  {saisons.map((n) => <button key={n} type="button" role="tab" aria-selected={n === sel} onClick={() => setSaison(n)} className={cx("min-h-11 shrink-0 rounded-full px-4 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", n === sel ? "bg-[#F27D26] text-zinc-950" : "bg-zinc-900 text-zinc-300 hover:text-[#F27D26]")}>{saisonNom(n)}</button>)}
                </div>
                <p className="mb-2 px-1 text-xs text-zinc-400">{plural(eps.filter((e) => e.season === sel).length, "épisode")}</p>
                <ul className="space-y-2">
                  {eps.filter((e) => e.season === sel).map((e) => {
                    const part = e.duration ? Math.min(100, Math.round((e.offset / e.duration) * 100)) : 0;
                    return (
                      <li key={e.key}>
                        <button type="button" onClick={() => setJoue(e)} aria-label={`Lire ${code(e)} ${e.title}${e.watched ? ", déjà vu" : ""}`} className="group relative flex min-h-14 w-full items-center gap-3 overflow-hidden rounded-2xl bg-zinc-900/70 p-3 text-left hover:ring-1 hover:ring-[#F27D26]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F27D26]">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F27D26]/15 text-[#F27D26]"><Play className="h-4 w-4" /></span>
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-sm font-semibold"><span className="mr-2 tabular-nums text-[#F27D26]">E{String(e.number).padStart(2, "0")}</span>{e.title || "Sans titre"}</span>
                            <span className="text-xs text-zinc-400">{[minutes(e.duration), part > 0 && !e.watched ? `commencé, ${part} %` : ""].filter(Boolean).join(" · ")}</span>
                          </span>
                          {e.watched && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-emerald-400"><Check className="h-4 w-4" />Vu</span>}
                          {part > 0 && !e.watched && <span aria-hidden="true" className="absolute bottom-0 left-0 h-[3px] bg-[#F27D26]" style={{ width: `${part}%` }} />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </div>, document.body);
}

/** Lecture d'un épisode : flux HLS relayé par Sérialis, arrêté dès qu'on quitte. */
function Lecteur({ show, ep, onEnd }: { show: Show; ep: WatchEpisode; onEnd: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [essai, setEssai] = useState(0);
  const lisible = useMemo(() => !!document.createElement("video").canPlayType("application/vnd.apple.mpegurl"), []);
  useEffect(() => {
    if (!lisible) return;
    let id: string | null = null, fini = false;
    setSrc(null); setErr(null);
    api.watchStart(show.id, ep.key).then((r) => { if (fini) { api.watchStop(r.id); return; } id = r.id; setSrc(r.src); }).catch((e) => { if (!fini) setErr(errText(e)); });
    const stop = () => { if (id) api.watchStop(id); id = null; };
    window.addEventListener("pagehide", stop);
    return () => { fini = true; window.removeEventListener("pagehide", stop); stop(); };
  }, [show.id, ep.key, essai, lisible]);
  if (!lisible) return <div className="p-4"><ErrorBox error="Ce navigateur ne sait pas lire ce flux vidéo : utilisez Chrome, Chromium, Edge ou Safari à jour." /></div>;
  return (
    <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
      {err ? <div className="w-full max-w-md space-y-2 p-4"><ErrorBox error={err} retry={() => setEssai((n) => n + 1)} />{AMIS_DISPONIBLES && /Lecture non autoris/.test(err) && <p className="text-xs text-zinc-300">Activez « Lecture autorisée » dans <a href="#tools"  className="text-[#F27D26] underline">Outils, Serveurs partagés avec moi</a>.</p>}</div> : !src ? <Loading label="Préparation de la vidéo par Plex…" /> : (
        <video ref={video} src={src} controls autoPlay playsInline className="h-full w-full bg-black object-contain" aria-label={`${show.title} ${code(ep)}`}
          onLoadedMetadata={() => { const v = video.current; if (v && ep.offset > 0 && !ep.watched && ep.offset < ep.duration * 0.95) v.currentTime = ep.offset / 1000; }}
          onEnded={onEnd}
          onError={() => { setSrc(null); setErr("La lecture a échoué : Plex n'a pas fourni une vidéo lisible par ce navigateur."); }} />
      )}
    </div>
  );
}
