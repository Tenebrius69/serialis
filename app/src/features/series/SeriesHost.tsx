import { useState } from "react";
import { api, type LinkResult, type Show } from "../../shared/api";
import { Button, Modal, errText, goPage, saveLS, useDialog } from "../../shared/ui";
import { LinkPicker, LinkResultBody } from "../identification/LinkPicker";
import { SeriesSheetBody } from "./SeriesSheet";

/**
 * Fiche série avec toutes ses actions (réglages, mise à jour, analyse, liaison, retrait).
 * Partagée par la Bibliothèque et le Planning : mêmes appels d'API, mêmes messages.
 */
export function SeriesHost({ show, onClose, onPatch, onReload, onRemoved }: {
  show: Show; onClose: () => void;
  onPatch: (id: number, p: Partial<Show>) => void;
  onReload: () => void;
  onRemoved: (id: number) => void;
}) {
  const { confirm, notify } = useDialog();
  const [cur, setCur] = useState<Show>(show);
  const [linking, setLinking] = useState(false);
  const guard = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) notify(ok); } catch (e) { notify(errText(e), "err"); }
  };
  const patch = (p: Partial<Show>) => { onPatch(cur.id, p); setCur((c) => ({ ...c, ...p })); };
  const remove = async () => {
    if (!(await confirm({ title: "Retirer de ma bibliothèque", message: `Action irréversible : « ${cur.title} » sera retirée de votre bibliothèque. Vos fichiers dans Plex ne sont pas touchés.`, confirmLabel: "Retirer", danger: true }))) return;
    await guard(async () => { await api.deleteShow(cur.rating_key); onRemoved(cur.id); onClose(); }, "Série retirée de la bibliothèque");
  };
  return (
    <>
      {!linking && (
        <Modal form wide title={cur.title} onClose={onClose} header={<></>}>
          <SeriesSheetBody show={cur} onClose={onClose}
            onChange={patch}
            onFavorite={(v) => guard(async () => { await api.setFavorite(cur.id, v); patch({ favorite: v ? 1 : 0 }); }, v ? "Ajoutée aux favoris" : "Retirée des favoris")}
            onSaveAgent={(v) => guard(async () => { await api.setAgent(cur.id, v); patch({ preferred_agent: v }); }, "Source des dates enregistrée")}
            onSaveUrl={(url) => guard(async () => { await api.setStreaming(cur.id, url); patch({ streaming_url: url }); }, "Lien enregistré")}
            onSync={() => guard(async () => { await api.syncShow(cur.rating_key); onReload(); }, "Série mise à jour")}
            onAnalyze={() => { saveLS("psp.audit.open", { id: cur.id, title: cur.title }); onClose(); goPage("audit"); }}
            onLink={() => setLinking(true)}
            onRemove={remove} />
        </Modal>
      )}
      {linking && <LinkModal show={cur} onClose={() => { setLinking(false); onClose(); }} onDone={() => { setLinking(false); onReload(); onClose(); }} />}
    </>
  );
}

/** Choix d'une série sur un site de dates : appliqué aussitôt (épisodes rechargés), avec le résultat affiché. */
export function LinkModal({ show, onClose, onDone }: { show: Show; onClose: () => void; onDone: () => void }) {
  const [done, setDone] = useState<LinkResult | null>(null);
  if (done) return (
    <Modal title="Liaison appliquée" onClose={onDone}>
      <LinkResultBody title={show.title} done={done} />
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button onClick={() => setDone(null)} className="min-h-11">Choisir une autre série</Button>
        <Button variant="primary" onClick={onDone} className="min-h-11">Terminer</Button>
      </div>
    </Modal>
  );
  return (
    <Modal title={`Lier « ${show.title} »`} onClose={onClose}>
      <LinkPicker show={show} onApplied={(r) => setDone(r)} />
    </Modal>
  );
}
