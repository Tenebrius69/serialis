import { useState, type ReactNode } from "react";
import { Wrench, RotateCcw, RefreshCw } from "lucide-react";
import { api } from "../../../shared/api";
import { PAGE_NAMES } from "../../../shared/labels";
import Securite from "../Securite";
import { RefreshModal, RunsList } from "../../plex/SyncPanel";
import Parcours, { type EtapeDemande } from "../../plex/Parcours";
import { Button, Card, Disclosure, Info, Input, PageTitle, ProgressBar, errText, useDialog, usePlexConn, useProgress, useTabAction } from "../../../shared/ui";

export default function Tools() {
  const { srv } = usePlexConn();
  const { notify, confirm } = useDialog();
  const [busy, setBusy] = useState<string | null>(null);
  const bars = useProgress(!!busy);
  const [refreshing, setRefreshing] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const [demande, setDemande] = useState<EtapeDemande | null>(null);
  const ouvrirEtape = (id: string) => setDemande((d) => ({ id, n: (d?.n ?? 0) + 1 }));

  const run = async (id: string, ok: (r: any) => string, fn: () => Promise<any>) => {
    setBusy(id);
    try { notify(ok(await fn())); } catch (e) { notify(errText(e), "err"); } finally { setBusy(null); }
  };
  const reset = async () => {
    if (!(await confirm({ title: "Action irréversible", message: "Toutes les séries de la bibliothèque seront supprimées. Cette action est irréversible.", confirmLabel: "Réinitialiser", danger: true }))) return;
    run("reset", () => "Bibliothèque réinitialisée", api.resetLibrary);
  };
  const noSrv = !srv;
  useTabAction((a) => {
    if (a === "connect") ouvrirEtape("connexion");
    else if (a === "compare") { if (srv) setRefreshing(true); else ouvrirEtape("connexion"); }
    else if (a === "streams") ouvrirEtape("pistes");
  });

  return (
    <>
      <PageTitle title={PAGE_NAMES.tools} />
      {bars.map(([k, s]) => <div key={k} className="mb-3"><ProgressBar value={s.current} max={s.total} label={s.label} /></div>)}
      <Parcours demande={demande} onSynced={() => setRunKey((k) => k + 1)} />
      <div>
        <Section icon={<RefreshCw className="h-4 w-4" />} title="Comparer avec Plex" info="Ajoute les nouvelles séries de Plex et signale celles qui ont disparu. Rien n'est supprimé de votre liste." text="Compare votre liste avec le serveur Plex connecté : nouveautés, changements, séries disparues. Quelques secondes.">
          <Button variant="primary" disabled={noSrv} onClick={() => setRefreshing(true)}>Actualiser</Button>
          {noSrv && <p className="mt-2 text-xs text-zinc-400">Connectez-vous d'abord à Plex (étape 1 ci-dessus).</p>}
          {noSrv && <Button className="mt-2" onClick={() => ouvrirEtape("connexion")}>Se connecter</Button>}
        </Section>
      </div>
      <div className="mt-4 space-y-4">
        <Disclosure title="Dernières exécutions" hint="Actualisations récentes"><RunsList refreshKey={runKey} /></Disclosure>
        <Securite />
        <Disclosure title={<><Wrench className="h-4 w-4 text-[#F27D26]" />Avancé</>} hint="Réinitialisation">
          <div className="space-y-6">
            <p className="flex items-center gap-1.5 text-xs text-zinc-400">Actions rares<Info sujet="Avancé">Actions rares : certaines modifient vos données et ne peuvent pas être annulées. Lisez bien avant de lancer.</Info></p>
            <div>
              <h2 className="mb-1 flex items-center gap-2 font-bold text-red-400"><RotateCcw className="h-4 w-4" />Réinitialiser</h2>
              <p className="mb-3 text-xs text-zinc-400">Supprime toute la bibliothèque (les clés et réglages sont conservés).</p>
              <Button variant="danger" disabled={!!busy} onClick={reset}>Réinitialiser la bibliothèque</Button>
            </div>
          </div>
        </Disclosure>
      </div>
      {refreshing && <RefreshModal srv={srv} onClose={() => setRefreshing(false)} onDone={() => setRunKey((k) => k + 1)} />}
    </>
  );
}

function Section({ icon, title, text, info, children }: { icon: ReactNode; title: string; text: string; info?: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="flex items-center font-bold mb-2 gap-2.5 text-sm text-zinc-100"><span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F27D26]/15 text-[#F27D26]">{icon}</span>{title}{info && <Info sujet={title}>{info}</Info>}</h2>
      <p className="mb-3 text-[13px] text-zinc-400">{text}</p>
      {children}
    </Card>
  );
}
