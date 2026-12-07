import { LogIn } from "lucide-react";
import { api } from "../../shared/api";
import { mode } from "../../shared/mode";
import type { Srv } from "../../shared/api";
import { PlexBrowser } from "./PlexConnect";
import { AMIS_DISPONIBLES } from "./raccord-amis";
import { Button, Empty, Loading, Modal, goPage, useAsync } from "../../shared/ui";

/** Panneau « Ajouter depuis Plex » : feuille plein écran sur téléphone, fenêtre sur PC (focus piégé, Échap, retour du focus : voir Modal). Une seule fenêtre pour Mon Plex et les serveurs d'amis ajoutés. */
export function AddFromPlexPanel({ srv, onClose, onAdded }: { srv: Srv | null; onClose: () => void; onAdded: () => void }) {
  const amis = useAsync(() => (mode.autonome || !AMIS_DISPONIBLES ? Promise.resolve([]) : api.amis().catch(() => [])), []);
  const suivis = (amis.data ?? []).filter((s) => s.added && s.state !== "retire");
  return (
    <Modal title="Ajouter depuis Plex" onClose={onClose} form wide>
      {amis.loading ? <Loading /> : srv || suivis.length ? <PlexBrowser srv={srv} amis={suivis} onAdded={onAdded} /> : (
        <Empty>
          Aucun serveur Plex n'est connecté : il faut d'abord vous connecter.
          <div className="mt-3 flex justify-center"><Button variant="primary" onClick={() => { onClose(); goPage("tools"); }}><LogIn className="h-3.5 w-3.5" />Se connecter</Button></div>
        </Empty>
      )}
    </Modal>
  );
}
