import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Clapperboard, ExternalLink, Play, X } from "lucide-react";
import { api } from "../../shared/api";
import { cx, useBackClose } from "../../shared/ui";

const BTN = "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-transparent bg-zinc-800/80 px-4 text-xs hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]";

/** Panneau plein écran : vignette puis, au clic seulement, le lecteur YouTube (youtube-nocookie). Échap ou le bouton ferme. */
function TrailerPanel({ youtube, recherche, title, onClose }: { youtube: string; recherche?: string; title: string; onClose: () => void }) {
  useBackClose(onClose);
  const [copie, setCopie] = useState(false);
  const copier = async () => { try { await navigator.clipboard.writeText(`https://www.youtube.com/watch?v=${youtube}`); setCopie(true); setTimeout(() => setCopie(false), 2000); } catch { /* copie impossible : le lien reste accessible par appui long */ } };
  const boite = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(false);
  useLayoutEffect(() => {
    const autres = [...document.body.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e !== boite.current && !e.inert);
    autres.forEach((e) => { e.inert = true; });
    const avant = document.activeElement as HTMLElement | null;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.fullscreenElement) { e.stopPropagation(); e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => { window.removeEventListener("keydown", k, true); autres.forEach((e) => { e.inert = false; }); avant?.focus?.({ preventScroll: true }); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div ref={boite} role="dialog" aria-modal="true" aria-label={`Bande-annonce : ${title}`} className="fixed inset-0 z-[80] flex flex-col bg-zinc-950 text-zinc-100" style={{ paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div className="flex shrink-0 items-center gap-2 px-2 py-1.5">
        <button type="button" autoFocus onClick={onClose} aria-label="Fermer la bande-annonce" className="inline-flex min-h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-zinc-200 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]"><X className="h-5 w-5" /></button>
        <h2 className="min-w-0 flex-1 truncate text-sm font-bold text-[#F27D26]">Bande-annonce · {title}</h2>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-2">
        <div className="relative aspect-video max-h-full w-full max-w-5xl overflow-hidden rounded-2xl bg-black">
          {lit ? (
            <iframe title={`Bande-annonce : ${title}`} src={`https://www.youtube-nocookie.com/embed/${youtube}?rel=0&autoplay=1`} className="absolute inset-0 h-full w-full border-0"
              referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox" />
          ) : (
            <button type="button" onClick={() => setLit(true)} aria-label="Lancer la bande-annonce" className="group absolute inset-0 flex items-center justify-center">
              <img src={`https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" referrerPolicy="no-referrer" />
              <span className="relative inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#F27D26] text-zinc-950 group-hover:scale-105"><Play className="h-7 w-7" fill="currentColor" /></span>
            </button>
          )}
        </div>
      </div>
      {/* Si la chaîne interdit la lecture hors de YouTube, le lecteur l'indique : on peut toujours l'ouvrir sur YouTube. */}
      <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 px-4 pb-3">
        <a href={`https://www.youtube.com/watch?v=${youtube}`} target="_blank" rel="noopener noreferrer" className={BTN}><ExternalLink className="h-3.5 w-3.5" />Ouvrir sur YouTube</a>
        {recherche && <a href={recherche} target="_blank" rel="noopener noreferrer" className={BTN}><ExternalLink className="h-3.5 w-3.5" />Chercher en français</a>}
        <button type="button" onClick={copier} className={BTN}><Copy className="h-3.5 w-3.5" />{copie ? "Lien copié" : "Copier le lien"}</button>
        <p className="w-full text-center text-xs text-zinc-400">Vidéo indisponible ici ? Certaines chaînes ne permettent la lecture que sur YouTube.</p>
        <p className="w-full text-center text-xs text-zinc-400 pc:hidden">Sans votre compte : appui long sur « Ouvrir sur YouTube » puis « Ouvrir dans un onglet de navigation privée », ou copiez le lien et collez-le dans un onglet privé.</p>
      </div>
    </div>, document.body);
}

/** Bouton « Bande-annonce » : lecteur intégré si AniList en fournit une, sinon recherche YouTube dans un nouvel onglet. */
export function TrailerButton({ showId, title, season, className }: { showId: number; title: string; season?: number; className?: string }) {
  const [info, setInfo] = useState<{ youtube: string | null; recherche: string } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true; setInfo(null);
    api.trailer(showId, season).then((r) => alive && setInfo(r)).catch(() => undefined);
    return () => { alive = false; };
  }, [showId, season]);
  const fallback = `https://www.youtube.com/results?search_query=${encodeURIComponent([title, season ? `saison ${season}` : "", "bande annonce VF VOSTFR"].filter(Boolean).join(" "))}`;
  if (info?.youtube) return <>
    <button type="button" onClick={() => setOpen(true)} className={cx(BTN, className)}><Clapperboard className="h-3.5 w-3.5" />Bande-annonce</button>
    {open && <TrailerPanel youtube={info.youtube} recherche={info.recherche} title={title} onClose={() => setOpen(false)} />}
  </>;
  return <a href={info?.recherche ?? fallback} target="_blank" rel="noopener noreferrer" className={cx(BTN, className)}><ExternalLink className="h-3.5 w-3.5" />Bande-annonce<span className="sr-only"> (recherche YouTube, nouvel onglet)</span></a>;
}
