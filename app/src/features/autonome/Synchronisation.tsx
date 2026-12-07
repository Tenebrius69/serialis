// Page « Synchronisation » de la version autonome (téléphone d'abord, portrait et paysage).
// Parcours : accueil + connexion Plex -> choix des bibliothèques -> état de synchronisation ; sauvegarde toujours à portée.
import { useEffect, useState } from "react";
import { RefreshCw, Smartphone, WifiOff, House } from "lucide-react";
import { api, autonome, statutPlex, STATUT_PLEX_EVENT } from "../../shared/api";
import { PAGE_NAMES } from "../../shared/labels";
import { RunsList } from "../plex/SyncPanel";
import { Button, Card, Disclosure, ErrorBox, Loading, PageTitle, errText, saveLS, useAsync, useDialog } from "../../shared/ui";
import ConnexionPlex from "./ConnexionPlex";
import Sauvegarde from "./Sauvegarde";
import { demanderPersistance } from "../../autonome/pwa";

export const CLE_ACCUEIL_VU = "psp.autonome.vu";
const quand = (iso: string | null) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais");

/** Choix des bibliothèques de séries à suivre : jamais toutes d'office. Modifiable plus tard. */
function ChoixBibliotheques({ onDone, annuler }: { onDone: () => void; annuler?: () => void }) {
  const liste = useAsync(autonome.bibliothequesPlex);
  const [coches, setCoches] = useState<Record<string, boolean> | null>(null);
  const [busy, setBusy] = useState(false);
  const { notify } = useDialog();
  const etat = coches ?? Object.fromEntries((liste.data ?? []).map((b) => [b.key, b.suivie]));
  const cles = Object.keys(etat).filter((k) => etat[k]);
  const valider = async () => {
    setBusy(true);
    try {
      await autonome.choisirBibliotheques(cles);
      onDone(); // l'écran passe à l'état de synchronisation pendant que la première synchronisation tourne
      await autonome.actualiser({ force: true });
    } catch (e) { notify(errText(e), "err"); } finally { setBusy(false); onDone(); }
  };
  if (liste.loading) return <Loading label="Lecture des bibliothèques Plex…" />;
  if (liste.error) return <ErrorBox error={liste.error} retry={liste.reload} />;
  if (!liste.data?.length) return <p className="text-xs text-zinc-400">Aucune bibliothèque de séries sur ce serveur.</p>;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-xs text-zinc-300">Cochez les bibliothèques de séries à suivre (au moins une). Vous pourrez changer ce choix plus tard.</legend>
      {liste.data.map((b) => (
        <label key={b.key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-zinc-950/60 px-3 text-sm has-[:checked]:ring-1 has-[:checked]:ring-[#F27D26]/70">
          <input type="checkbox" className="h-5 w-5 accent-[#F27D26]" checked={!!etat[b.key]} onChange={(e) => setCoches({ ...etat, [b.key]: e.target.checked })} />
          {b.title}
        </label>
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button variant="primary" disabled={!cles.length || busy} onClick={valider}>Suivre {cles.length > 1 ? "ces bibliothèques" : "cette bibliothèque"}</Button>
        {annuler && <Button onClick={annuler}>Annuler</Button>}
      </div>
    </fieldset>
  );
}

/** Aide d'installation (Android Chrome ; iPhone en une ligne). */
function AideInstallation() {
  return (
    <Disclosure title="Installer l'application" hint="Pour l'ouvrir comme une appli, même hors ligne">
      <ol className="list-decimal space-y-1 pl-5 text-xs text-zinc-300">
        <li>Sur Android, ouvrez cette page dans <span className="font-semibold text-zinc-100">Chrome</span>.</li>
        <li>Touchez le menu <span className="font-semibold text-zinc-100">⋮</span>, puis <span className="font-semibold text-zinc-100">Installer l'application</span>.</li>
        <li>Lancez ensuite Sérialis depuis l'écran d'accueil : il fonctionne sans réseau avec les données déjà gardées.</li>
      </ol>
      <p className="mt-2 text-xs text-zinc-400">Sur iPhone : Safari, bouton Partager, puis « Sur l'écran d'accueil ».</p>
    </Disclosure>
  );
}

function Accueil({ onConnecte }: { onConnecte: () => void }) {
  return (
    <Card>
      <div className="mb-3 flex items-center gap-3">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F27D26]/15 text-[#F27D26]"><Smartphone className="h-5 w-5" /></span>
        <h2 className="text-base font-bold text-zinc-100">Bienvenue dans Sérialis</h2>
      </div>
      <ul className="mb-4 space-y-2 text-xs text-zinc-300">
        <li><span className="font-semibold text-zinc-100">Tout reste dans votre téléphone.</span> Pas de compte Sérialis, pas de serveur : vos séries, vos dates de sortie et vos réglages sont gardés ici.</li>
        <li><span className="font-semibold text-zinc-100">Plex fournit votre bibliothèque.</span> Connectez-vous une fois, sur le Wi-Fi de la maison, pour lire vos séries et vos épisodes.</li>
        <li><span className="font-semibold text-zinc-100">Dehors, l'appli continue.</span> Elle garde ses données et met à jour seulement les dates de sortie.</li>
      </ul>
      <ConnexionPlex onConnecte={onConnecte} />
      <div className="mt-4"><AideInstallation /></div>
    </Card>
  );
}

export default function Synchronisation() {
  const etat = useAsync(autonome.etat);
  const [busy, setBusy] = useState(false);
  const [modif, setModif] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const [injoignable, setInjoignable] = useState(statutPlex.injoignable);
  const { notify, confirm } = useDialog();
  const e = etat.data;
  useEffect(() => {
    const h = () => setInjoignable(statutPlex.injoignable);
    window.addEventListener(STATUT_PLEX_EVENT, h);
    return () => window.removeEventListener(STATUT_PLEX_EVENT, h);
  }, []);
  useEffect(() => { if (e?.connecte) saveLS(CLE_ACCUEIL_VU, true); }, [e?.connecte]);
  const [protege, setProtege] = useState<boolean | null>(null);
  const synchroFaite = !!e?.derniereSynchro;
  useEffect(() => { if (synchroFaite) demanderPersistance().then(setProtege); }, [synchroFaite]);
  const rafraichir = () => { etat.reload(); setRunKey((k) => k + 1); };

  const actualiser = async () => {
    setBusy(true);
    try {
      const r = await autonome.actualiser({ force: true });
      if (r.statut === "plex_injoignable") notify("Plex ne répond pas : seules les dates des épisodes ont été mises à jour", "err");
      else if (r.statut === "annule") notify("Synchronisation annulée : elle reprendra où elle s'est arrêtée");
      else notify(`Synchronisation terminée : ${r.ajoutees} nouvelle(s), ${r.modifiees} modifiée(s), ${r.retirees} disparue(s)`);
    } catch (x) { notify(errText(x), "err"); } finally { setBusy(false); rafraichir(); }
  };
  const deconnecter = async () => {
    if (!(await confirm({ title: "Se déconnecter de Plex", message: "Sérialis oublie l'autorisation Plex de ce téléphone. Vos séries et vos dates restent ; il faudra se reconnecter pour relire Plex.", confirmLabel: "Se déconnecter" }))) return;
    try { await api.plexDisconnect(); rafraichir(); } catch (x) { notify(errText(x), "err"); }
  };

  const connecte = !!e?.connecte, aChoisir = connecte && (e!.bibliothequesAChoisir || modif);
  return (
    <>
      <PageTitle title={PAGE_NAMES.synchro} />
      {etat.loading && !e && <Loading />}
      {etat.error && <ErrorBox error={etat.error} retry={etat.reload} />}
      {e && (
        <div className="space-y-4 landscape:grid landscape:grid-cols-2 landscape:items-start landscape:gap-4 landscape:space-y-0">
          <div className="space-y-4">
            {!connecte && <Accueil onConnecte={rafraichir} />}
            {aChoisir && (
              <Card>
                <h2 className="mb-2 text-sm font-bold text-zinc-100">Bibliothèques à suivre</h2>
                <ChoixBibliotheques onDone={() => { setModif(false); rafraichir(); }} annuler={e.bibliothequesAChoisir ? undefined : () => setModif(false)} />
              </Card>
            )}
            {connecte && !aChoisir && (
              <Card>
                <h2 className="mb-1 text-sm font-bold text-zinc-100">Synchronisation</h2>
                {injoignable && (
                  <p role="status" className="mb-3 flex items-start gap-2 rounded-2xl bg-amber-950/60 px-3 py-2 text-xs text-amber-300"><House className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />Hors de la maison : dates seulement. Plex ne répond pas ; les épisodes de la bibliothèque seront relus au retour sur le Wi-Fi de la maison.</p>
                )}
                {typeof navigator !== "undefined" && navigator.onLine === false && (
                  <p role="status" className="mb-3 flex items-start gap-2 rounded-2xl bg-amber-950/60 px-3 py-2 text-xs text-amber-300"><WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />Hors ligne : l'actualisation reprendra avec le réseau.</p>
                )}
                <p className="mb-3 text-xs text-zinc-400">Serveur <span className="font-semibold text-zinc-200">{e.serveur}</span>. Dernière synchronisation : {quand(e.derniereSynchro)}{e.perimee && e.derniereSynchro ? " (plus de 6 heures)" : ""}{e.reprise ? " · une synchronisation interrompue peut reprendre" : ""}.</p>
                {protege !== null && (
                  <p className="mb-3 text-xs text-zinc-400">Stockage : <span className={protege ? "font-semibold text-emerald-400" : "font-semibold text-amber-300"}>{protege ? "stockage protégé" : "peut être effacé par le navigateur"}</span>{protege ? "" : ". Installez l'application pour mieux le protéger, et pensez à la sauvegarde."}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" className="min-h-11" disabled={busy} onClick={actualiser}><RefreshCw className="h-3.5 w-3.5" />Actualiser</Button>
                  {busy && <Button onClick={() => autonome.annulerActualisation()}>Annuler</Button>}
                  <Button disabled={busy} onClick={() => setModif(true)}>Changer les bibliothèques</Button>
                </div>
              </Card>
            )}
          </div>
          <div className="space-y-4">
            {connecte && !aChoisir && <Disclosure title="Journal" hint="Synchronisations récentes"><RunsList refreshKey={runKey} /></Disclosure>}
            <Sauvegarde onImporte={rafraichir} />
            {connecte && <div><Button variant="quiet" onClick={deconnecter}>Se déconnecter de Plex</Button></div>}
          </div>
        </div>
      )}
    </>
  );
}
