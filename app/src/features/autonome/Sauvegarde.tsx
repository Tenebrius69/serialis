// Sauvegarde de la version autonome : export et import JSON des données du téléphone (jamais le jeton Plex).
import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { autonome } from "../../shared/api";
import { Button, Card, errText, useDialog } from "../../shared/ui";

const MAX_OCTETS = 50_000_000;

export default function Sauvegarde({ onImporte }: { onImporte: () => void }) {
  const [busy, setBusy] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const { notify, confirm } = useDialog();

  const exporter = async () => {
    setBusy(true);
    try {
      const texte = await autonome.exporterSauvegarde();
      const a = document.createElement("a");
      const url = URL.createObjectURL(new Blob([texte], { type: "application/json" }));
      a.href = url; a.download = `serialis-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      notify("Sauvegarde enregistrée dans vos téléchargements");
    } catch (e) { notify(errText(e), "err"); } finally { setBusy(false); }
  };

  const choisi = async (fichier: File | undefined) => {
    if (champ.current) champ.current.value = "";
    if (!fichier) return;
    if (fichier.size > MAX_OCTETS) { notify("Ce fichier est trop gros pour être une sauvegarde Sérialis", "err"); return; }
    setBusy(true);
    try {
      const texte = await fichier.text();
      if (!(await confirm({ title: "Restaurer cette sauvegarde ?", message: `Les séries, dates et réglages de ce téléphone seront remplacés par ceux de « ${fichier.name} ». Pensez à exporter d'abord si vous voulez garder l'état actuel. Votre connexion à Plex n'est pas touchée.`, confirmLabel: "Remplacer" }))) return;
      await autonome.importerSauvegarde(texte);
      notify("Sauvegarde restaurée");
      onImporte();
    } catch (e) { notify(errText(e), "err"); } finally { setBusy(false); }
  };

  return (
    <Card>
      <h2 className="mb-1 text-sm font-bold text-zinc-100">Sauvegarde</h2>
      <p className="mb-3 text-xs text-zinc-400">Vos données ne vivent que dans ce téléphone. Gardez une copie dans un fichier : elle sert aussi à les retrouver sur un autre appareil. Le fichier ne contient pas l'autorisation Plex ; il faudra se reconnecter.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={exporter}><Download className="h-3.5 w-3.5" />Exporter</Button>
        <Button disabled={busy} onClick={() => champ.current?.click()}><Upload className="h-3.5 w-3.5" />Importer…</Button>
        <input ref={champ} type="file" accept="application/json,.json" className="hidden" aria-label="Choisir un fichier de sauvegarde" onChange={(e) => choisi(e.target.files?.[0])} />
      </div>
    </Card>
  );
}
