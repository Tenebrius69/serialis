import { lienSur } from "../../shared/lien-sur";
import { useEffect, useState } from "react";
import { Check, ExternalLink, Link2, TriangleAlert } from "lucide-react";
import { api, type Suggestions } from "../../shared/api";
import { Button, Empty, Input, Loading, cx, errText, useAsync } from "../../shared/ui";
import { plural, serviceLabel } from "../../shared/labels";
import { Card } from "./AuditParts";

type Cand = { service: string; id: number; name: string; year: string | null; episodes: number };
type Hit = { service: string; id: number; name: string; year: string | null; episodes: number | null };

/** Recherche élargie : chaque titre sur TVMaze et AniList, fusion sans doublon, année la plus proche de celle de Plex d'abord. */
export async function rechercheElargie(titres: string[], anneePlex: number | null): Promise<Hit[]> {
  const uniques = titres.map((t) => t.trim()).filter((t, i, l) => t && l.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i);
  const jobs = uniques.flatMap((t) => (["tvmaze", "anilist"] as const).map((service) => api.search(service, t).then((r) => r.map((h): Hit => ({ service, id: Number(h.id), name: h.name, year: h.year != null && h.year !== "" ? String(h.year) : null, episodes: h.episodes ?? null })))));
  const res = await Promise.allSettled(jobs);
  const ok = res.filter((r): r is PromiseFulfilledResult<Hit[]> => r.status === "fulfilled");
  if (!ok.length && res.length) throw (res[0] as PromiseRejectedResult).reason;
  const vus = new Set<string>(), out: Hit[] = [];
  for (const h of ok.flatMap((r) => r.value)) { const k = `${h.service}:${h.id}`; if (!vus.has(k)) { vus.add(k); out.push(h); } }
  const ecart = (h: Hit) => (anneePlex && h.year && Number(h.year) ? Math.abs(Number(h.year) - anneePlex) : 999);
  return out.sort((a, b) => ecart(a) - ecart(b));
}

/** Adresses de recherche sur les sites (titre encodé). */
export const liensRecherche = (titre: string) => {
  const t = encodeURIComponent(titre.trim());
  return [["TVMaze", `https://www.tvmaze.com/search?q=${t}`], ["AniList", `https://anilist.co/search/anime?search=${t}`], ["TheTVDB", `https://www.thetvdb.com/search?query=${t}`], ["TMDB", `https://www.themoviedb.org/search/tv?query=${t}`]] as const;
};

/** Reconnaît une adresse de fiche (tvmaze.com/shows/ID, anilist.co/anime/ID) ou un nombre seul (identifiant du site choisi). */
export function lireLien(texte: string, siteChoisi: string): { service: string; id: number; imdb?: string } | null {
  const t = texte.trim();
  const im = /imdb\.com\/(?:[a-z]{2}\/)?title\/(tt\d{5,10})/i.exec(t);
  if (im) return { service: "imdb", id: 0, imdb: im[1].toLowerCase() };
  const tv = /tvmaze\.com\/shows\/(\d+)/i.exec(t), an = /anilist\.co\/anime\/(\d+)/i.exec(t);
  if (tv) return { service: "tvmaze", id: Number(tv[1]) };
  if (an) return { service: "anilist", id: Number(an[1]) };
  if (/^\d+$/.test(t) && Number(t) > 0) return { service: siteChoisi, id: Number(t) };
  return null;
}

/** Écart entre la fiche du site et Plex : texte d'alerte, ou null si tout colle. */
export function ecartSource(plexYear: number | null, plexFiles: number, siteYear: string | null, siteEps: number): string | null {
  const y = siteYear ? Number(siteYear) : NaN;
  const annee = plexYear && Number.isFinite(y) && Math.abs(y - plexYear) > 2;
  const nombre = siteEps > 2 * plexFiles + 10;
  if (!annee && !nombre) return null;
  return `Plex : ${plexYear ?? "année inconnue"}, ${plural(plexFiles, "fichier")} — le site : ${siteYear ?? "année inconnue"}, ${plural(siteEps, "épisode")}. Vérifiez le lien.`;
}

/** Carte « Source des dates » du détail d'une série de l'Audit : lien actuel, alerte, changement avec aperçu, confirmation. */
export function SourceCard({ id, ratingKey, title, year, look, onChanged, onReaudit }: { id: number; ratingKey: string; title: string; year: number | null; look: "sheet" | "bare"; onChanged: () => void; onReaudit?: () => void | Promise<void> }) {
  const det = useAsync(() => api.identDetail(id), [id]);
  const conf = useAsync(async () => (await api.identification()).confirmedItems?.some((x) => x.id === id) ?? false, [id]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(title);
  const [lien, setLien] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [cand, setCand] = useState<Cand | null>(null);
  const [sug, setSug] = useState<Suggestions | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setOpen(false); setCand(null); setHits(null); setErr(null); setLien(""); setQ(title); setSug(null); }, [id, title]);
  const d = det.data, site = d?.site ?? null;
  const files = d?.plex.files ?? 0;
  const alerte = site ? ecartSource(d?.year ?? year, files, site.year, site.episodes) : null;

  const ouvrir = () => {
    const v = !open; setOpen(v);
    if (v && !sug) api.suggestions(id).then(setSug).catch(() => setSug({ plex: { title, year, originalTitle: null }, suggestions: [] }));
  };
  const voir = async (s: string, n: number) => {
    setBusy(true); setErr(null); setCand(null);
    try { const p = await api.preview(s, n); setCand({ service: s, id: n, name: p.name, year: p.year, episodes: p.episodes }); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  };
  const chercher = async () => {
    setBusy(true); setErr(null); setCand(null);
    try { setHits(await rechercheElargie([q, sug?.plex.originalTitle ?? ""], d?.year ?? year)); } catch (e) { setErr(errText(e)); setHits(null); }
    finally { setBusy(false); }
  };
  const colle = (v: string) => {
    setLien(v);
    const r = lireLien(v, "tvmaze");
    if (r?.imdb) {
      setBusy(true); setErr(null); setCand(null);
      api.previewImdb(r.imdb).then((p) => setCand({ service: "tvmaze", id: p.id, name: p.name, year: p.year, episodes: p.episodes })).catch((e) => setErr(errText(e))).finally(() => setBusy(false));
    } else if (r) voir(r.service, r.id);
  };
  const valider = async () => {
    if (!cand) return;
    setBusy(true); setErr(null);
    try {
      await api.link(ratingKey, cand.service === "tvmaze" ? { tvmaze_id: cand.id } : cand.service === "anilist" ? { anilist_id: cand.id } : { betaseries_id: cand.id });
      setOpen(false); setCand(null); setHits(null); setLien("");
      det.reload(); conf.reload(); onChanged();
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  };
  const garder = async () => {
    setBusy(true); setErr(null);
    try { await api.confirmLink(id, true); conf.reload(); } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  };
  const continu = d?.numbering === "absolute";
  const basculer = async (v: boolean) => {
    setBusy(true); setErr(null);
    try { await api.setNumbering(id, v ? "absolute" : null); await (onReaudit ?? onChanged)(); det.reload(); conf.reload(); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  };
  const apercuEcart = cand ? ecartSource(d?.year ?? year, files, cand.year, cand.episodes) : null;

  return (
    <Card look={look} title="Source des dates" icon={Link2} info="Le site qui fournit les dates et les épisodes de cette série. Si le lien est faux, l'audit compte de faux manquants.">
      {det.loading && !d ? <Loading /> : det.error ? <p className="text-xs text-red-400">{det.error}</p> : (
        <div className="space-y-2 text-xs">
          {site ? (
            <p className="break-words text-sm text-zinc-100">
              <b>{serviceLabel(site.service)}</b> · {site.name ?? "Nom non lu"}{site.year ? ` · ${site.year}` : ""} · {plural(site.episodes, "épisode")}
              {lienSur(site.url) && <a href={lienSur(site.url)} target="_blank" rel="noreferrer" className="ml-2 inline-flex min-h-6 items-center gap-1 text-xs text-zinc-400 hover:text-[#F27D26]">Voir sur le site<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>}
            </p>
          ) : <p className="text-sm text-zinc-300">Aucune source.</p>}
          {alerte && <p role="alert" className="flex items-start gap-1.5 rounded-xl bg-[#F27D26]/15 p-2 text-[#F27D26]"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{alerte}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="soft" onClick={ouvrir} aria-expanded={open} className="max-[699px]:min-h-11">Changer</Button>
            {site && (conf.data ? <span className="inline-flex items-center gap-1 rounded-full bg-green-400/15 px-3 py-1 text-green-300"><Check className="h-3.5 w-3.5" aria-hidden="true" />Lien confirmé</span>
              : <Button variant="quiet" onClick={garder} disabled={busy} className="max-[699px]:min-h-11">Garder ce lien</Button>)}
          </div>
          <div className="space-y-1.5 rounded-2xl bg-zinc-950/60 p-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-zinc-100">
              <input type="checkbox" role="switch" checked={continu} disabled={busy} onChange={(e) => basculer(e.target.checked)} aria-label="Numérotation continue" className="h-5 w-5 shrink-0 accent-[#F27D26]" />
              Numérotation continue
            </label>
            <p className="text-zinc-400">Plex et le site ne découpent pas les saisons pareil : les épisodes sont comparés bout à bout (hors spéciaux).</p>
            {!continu && d?.numberingHint && <p className="flex items-start gap-1.5 text-[#F27D26]"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />Plex et le site semblent numérotés différemment : essayer la numérotation continue.</p>}
            {err && !open && <p role="alert" className="text-red-400">{err}</p>}
          </div>
          {open && (
            <div className="space-y-2 rounded-2xl bg-zinc-950/60 p-3">
              {sug?.suggestions.map((p) => (
                <div key={`${p.service}${p.id}`} className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#F27D26]/10 p-2">
                  <p className="min-w-0 flex-1 break-words text-zinc-100">Plex indique : <b>{serviceLabel(p.service)} · {p.name}</b>{p.year ? ` · ${p.year}` : ""}{p.episodes ? ` · ${plural(p.episodes, "épisode")}` : ""}<span className="block text-zinc-400">{p.raison}</span></p>
                  <Button variant="soft" onClick={() => voir(p.service, p.id)} disabled={busy} className="max-[699px]:min-h-11 max-[699px]:w-full">Utiliser cette fiche</Button>
                </div>))}
              <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); chercher(); }}>
                <Input aria-label="Titre à rechercher" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-0 flex-1 max-[699px]:min-h-11" />
                <Button variant="primary" type="submit" disabled={busy || !q.trim()} className="max-[699px]:min-h-11">Chercher</Button>
              </form>
              <Input aria-label="Coller le lien de la fiche" placeholder="… ou coller le lien (tvmaze.com/shows/…, anilist.co/anime/…, imdb.com/title/tt…)" value={lien} onChange={(e) => colle(e.target.value)} className="w-full max-[699px]:min-h-11" />
              {busy && <Loading />}
              {err && <p role="alert" className="text-red-400">{err}</p>}
              {hits && !hits.length && <Empty>Aucun résultat.</Empty>}
              {hits && !cand && <ul className="space-y-1">{hits.map((h) => (
                <li key={`${h.service}${h.id}`}><button type="button" onClick={() => voir(h.service, h.id)} className="flex min-h-11 w-full items-center gap-2 rounded-2xl bg-zinc-900 px-3 text-left hover:ring-1 hover:ring-[#F27D26]/70">
                  <span className="min-w-0 flex-1 break-words"><b>{h.name}</b></span><span className="shrink-0 text-right text-zinc-400">{[serviceLabel(h.service), h.year, h.episodes ? `${h.episodes} ép.` : null].filter(Boolean).join(" · ")}</span>
                </button></li>))}</ul>}
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-400">Chercher sur :
                {liensRecherche(sug?.plex.title ?? q).map(([nom, href]) => <a key={nom} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center gap-1 hover:text-[#F27D26] max-[699px]:min-h-11">{nom}<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>)}
              </p>
              {cand && (
                <div className={cx("space-y-2 rounded-2xl p-3", apercuEcart ? "bg-[#F27D26]/15" : "bg-green-400/10")} aria-live="polite">
                  <p className="break-words text-sm font-semibold text-zinc-100">{serviceLabel(cand.service)} · {cand.name}{cand.year ? ` · ${cand.year}` : ""} · {plural(cand.episodes, "épisode")}</p>
                  <p className={apercuEcart ? "text-[#F27D26]" : "text-green-300"}>{apercuEcart ?? `Cohérent avec Plex : ${d?.year ?? year ?? "année inconnue"}, ${plural(files, "fichier")}.`}</p>
                  <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={valider} disabled={busy} className="max-[699px]:min-h-11 max-[699px]:w-full">Valider ce lien</Button><Button variant="quiet" onClick={() => setCand(null)} className="max-[699px]:min-h-11">Annuler</Button></div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
