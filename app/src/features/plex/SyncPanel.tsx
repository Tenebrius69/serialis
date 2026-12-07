import { useEffect, useRef, useState } from "react";
import { Captions } from "lucide-react";
import { api, type IncrementalResult, type Srv, type StreamsResult, type SyncRun } from "../../shared/api";
import { dbDate, plural } from "../../shared/labels";
import { Button, Empty, ErrorBox, Loading, Modal, ProgressBar, errText, goPage, saveLS, useAsync, useDialog, useProgress } from "../../shared/ui";

/** Modale « Actualiser » : sync incrémentale Plex, résultat, ajout explicite des nouvelles séries. */
export function RefreshModal({ srv, onClose, onDone, onAdd }: { srv: Srv | null; onClose: () => void; onDone?: () => void; onAdd?: () => void }) {
  const [res, setRes] = useState<IncrementalResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const run = async () => {
    if (!srv) return;
    setBusy(true); setErr(null);
    try { setRes(await api.syncIncremental(srv)); onDone?.(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  useEffect(() => { if (!started.current) { started.current = true; run(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const rows: [string, number][] = res ? [["Nouvelles", res.added], ["Modifiées", res.modified], ["Disparues", res.removed], ["Inchangées", res.unchanged], ["Échecs", res.failed]] : [];
  return (
    <Modal title="Actualisation depuis Plex" onClose={onClose}>
      {!srv && <Empty>Aucun serveur connecté.<br />Connectez-vous à Plex dans Outils.<div className="mt-3 flex justify-center"><Button variant="primary" onClick={() => { onClose(); goPage("tools"); }}>Se connecter</Button></div></Empty>}
      {busy && <Loading label="Actualisation en cours (quelques secondes)…" />}
      {err && <ErrorBox error={err} retry={run} />}
      {res && !busy && (
        <div className="space-y-3 text-xs">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
            {rows.map(([l, n]) => <div key={l} className="contents"><dt className="text-zinc-400">{l}</dt><dd className={l === "Échecs" && n ? "text-red-400" : ""}>{n}</dd></div>)}
          </dl>
          <p className="text-zinc-400">Durée : {res.seconds} s</p>
          {res.available > 0 && (
            <p className="rounded-2xl bg-zinc-950/60 px-4 py-3 text-zinc-400">
              {plural(res.available, "série")} Plex dans une section non suivie : ouvrez « Ajouter depuis Plex » dans la Bibliothèque pour {res.available > 1 ? "les ajouter" : "l'ajouter"}. Les nouvelles séries des sections déjà suivies sont ajoutées automatiquement.
              <span className="mt-2 flex"><Button onClick={() => { onClose(); if (onAdd) onAdd(); else { saveLS("psp.library.addplex", true); goPage("library"); } }}>Ajouter depuis Plex</Button></span>
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Dernières exécutions de synchronisation. */
export function RunsList({ refreshKey }: { refreshKey: number }) {
  const runs = useAsync(api.syncRuns, [refreshKey]);
  if (runs.loading) return <Loading />;
  if (runs.error) return <ErrorBox error={runs.error} retry={runs.reload} />;
  if (!runs.data?.length) return <p className="text-xs text-zinc-400">Aucune exécution enregistrée.</p>;
  const kind = (r: SyncRun) => (r.kind === "incremental" ? "Actualisation" : r.kind);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Dernières exécutions</caption>
        <thead className="text-zinc-400"><tr><th className="pr-2">Date</th><th className="pr-2">Type</th><th className="pr-2">Source</th><th className="pr-2">+</th><th className="pr-2">~</th><th className="pr-2">−</th><th>Échecs</th></tr></thead>
        <tbody>
          {runs.data.slice(0, 8).map((r) => (
            <tr key={r.id} className="border-t border-zinc-800/60 tel:[&>td]:py-2">
              <td className="pr-2">{dbDate(r.started_at).toLocaleString("fr-FR")}</td><td className="pr-2">{kind(r)}</td><td className="pr-2">{r.source_name ?? "—"}</td>
              <td className="pr-2">{r.added}</td><td className="pr-2">{r.modified}</td><td className="pr-2">{r.removed}</td><td>{r.failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Lecture des pistes audio et sous-titres (longue, reprenable). */
export function StreamsPanel({ srv }: { srv: Srv | null }) {
  const { notify } = useDialog();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<StreamsResult | null>(null);
  const bars = useProgress(busy, (k) => k === "plex-streams");
  const go = async () => {
    setBusy(true);
    try { const r = await api.syncStreams(srv ?? undefined); setLast(r); notify(`Pistes lues : ${plural(r.processed, "fichier")}, ${plural(r.remaining, "restant")}`); }
    catch (e) { notify(errText(e), "err"); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-zinc-400">La première lecture est longue : les fichiers sont lus un par un. Vous pouvez fermer la page, la lecture continue. Si elle est interrompue, relancez-la : seuls les fichiers restants sont lus. Lancez d'abord un audit complet. La lecture ne peut pas être arrêtée depuis cette page.</p>
      <Button disabled={busy} onClick={go}><Captions className="h-3.5 w-3.5" />Lire les pistes (audio, sous-titres)</Button>
      {bars.map(([k, s]) => <ProgressBar key={k} value={s.current} max={s.total} label={s.label} />)}
      {last && <p className="text-xs text-zinc-400">{plural(last.processed, "fichier lu", "fichiers lus")} · {plural(last.audio, "piste")} audio · {plural(last.subtitle, "sous-titre")} · {plural(last.failed, "échec")} · {plural(last.remaining, "restant")}</p>}
    </div>
  );
}
