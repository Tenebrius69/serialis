import { useEffect, useState, type ReactNode } from "react";
import { Check, ChevronDown, Plus, UserCheck, ListChecks } from "lucide-react";
import { api } from "../../shared/api";
import { plural } from "../../shared/labels";
import { PlexConnection } from "./PlexConnect";
import { StreamsPanel } from "./SyncPanel";
import { AMIS_DISPONIBLES, ServeursPartages } from "./raccord-amis";
import { mode } from "../../shared/mode";
import { Button, cx, goPage, saveLS, useAsync, usePlexConn } from "../../shared/ui";

/** Demande d'ouverture d'une étape (menu d'appui long, boutons « Se connecter »). */
export interface EtapeDemande { id: string; n: number }
type Etat = "done" | "todo" | "doing" | "off";
interface Etape { id: string; titre: string; etat: Etat; statut: string; pourquoi?: string; corps: ReactNode }

/** Ouvre le panneau « Ajouter depuis Plex » de la Bibliothèque. */
export const ouvrirAjoutPlex = () => { saveLS("psp.library.addplex", true); goPage("library"); };

/** Parcours de mise en route d'Outils : connexion, séries, identification, audit, pistes. Chaque étape dit où elle en est ; les suivantes sont grisées tant que la précédente manque. */
export default function Parcours({ demande, onSynced }: { demande: EtapeDemande | null; onSynced?: () => void }) {
  const { conn, srv } = usePlexConn();
  const lib = useAsync(api.library);
  const ident = useAsync(() => (srv ? api.identification().catch(() => null) : Promise.resolve(null)), [!!srv]);
  const [ouvert, setOuvert] = useState<string | null | undefined>(undefined);
  const actives = lib.data ? lib.data.filter((s) => !s.removed_at && !s.partage) : null;
  const n = actives ? actives.length : null;
  // Séries des serveurs partagés : suivies aussi, mais comptées à part (les étapes portent sur votre serveur).
  const nPartagees = lib.data ? lib.data.filter((s) => !s.removed_at && s.partage).length : 0;
  const vide = n === 0;
  const controlees = actives ? actives.filter((s) => s.last_audit_at).length : 0;
  const amis = useAsync(() => (srv && !mode.autonome && AMIS_DISPONIBLES ? api.amis().catch(() => null) : Promise.resolve(null)), [!!srv]);
  const nAmis = amis.data ? amis.data.filter((x) => x.added && x.state !== "retire").length : 0;
  const aIdentifier = ident.data ? ident.data.counts.unlinked : null;

  useEffect(() => { if (!srv) setOuvert(undefined); }, [srv]);
  useEffect(() => {
    if (!demande) return;
    setOuvert(demande.id);
    setTimeout(() => document.getElementById(`etape-${demande.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 50);
  }, [demande]);

  const etapes: Etape[] = [
    {
      id: "connexion", titre: "Se connecter à Plex",
      etat: srv ? "done" : "todo",
      statut: srv ? `Connecté${conn.user ? ` (${conn.user})` : ""} · serveur ${conn.serverName}` : "Pas encore connecté",
      corps: <PlexConnection onSynced={() => { lib.reload(); ident.reload(); }} />,
    },
    ...(mode.autonome || !AMIS_DISPONIBLES ? [] : [{
      id: "partages", titre: "Serveurs partagés avec moi",
      etat: (!srv ? "off" : nAmis ? "done" : "todo") as Etat,
      statut: nAmis ? plural(nAmis, "serveur suivi", "serveurs suivis") : "Facultatif",
      pourquoi: "Connectez-vous d'abord à Plex.",
      corps: <ServeursPartages onSynced={() => { amis.reload(); lib.reload(); onSynced?.(); }} onReconnect={() => setOuvert("connexion")} />,
    }]),
    {
      id: "series", titre: "Choisir les séries",
      etat: !srv ? "off" : n ? "done" : "todo",
      statut: n === null ? "Vérification…" : n ? `${plural(n, "série suivie", "séries suivies")} sur votre serveur${nPartagees ? ` · ${nPartagees} partagée${nPartagees > 1 ? "s" : ""} en plus` : ""}` : "Aucune série suivie",
      pourquoi: "Connectez-vous d'abord à Plex.",
      corps: (
        <div className="space-y-3">
          <p className="text-[13px] text-zinc-400">Choisissez dans vos sections Plex les séries à suivre. Vous pouvez en ajouter d'autres à tout moment depuis la Bibliothèque.</p>
          <Button variant={n ? "default" : "primary"} onClick={ouvrirAjoutPlex}><Plus className="h-3.5 w-3.5" />Ajouter depuis Plex</Button>
        </div>
      ),
    },
    {
      id: "identifier", titre: "Identifier",
      etat: vide || !srv ? "off" : aIdentifier === 0 ? "done" : "todo",
      statut: aIdentifier === null ? "À vérifier" : aIdentifier === 0 ? "Toutes les séries sont identifiées" : plural(aIdentifier, "série à identifier", "séries à identifier"),
      pourquoi: !srv ? "Connectez-vous d'abord à Plex." : "Ajoutez d'abord des séries.",
      corps: (
        <div className="space-y-3">
          <p className="text-[13px] text-zinc-400">Relie chaque série de Plex à sa fiche sur un site de dates, pour connaître les épisodes attendus.</p>
          <Button onClick={() => { saveLS("psp.audit.ident", true); goPage("audit"); }}><UserCheck className="h-3.5 w-3.5" />Ouvrir l'identification</Button>
        </div>
      ),
    },
    {
      id: "audit", titre: "Auditer",
      etat: vide || !srv ? "off" : n && controlees === n ? "done" : "todo",
      statut: controlees && n ? `${controlees} sur ${plural(n, "série", "séries")} de votre serveur contrôlée${controlees > 1 ? "s" : ""}` : "À lancer depuis l'Audit",
      pourquoi: !srv ? "Connectez-vous d'abord à Plex." : "Ajoutez d'abord des séries.",
      corps: (
        <div className="space-y-3">
          <p className="text-[13px] text-zinc-400">Compare chaque série avec ce que contient Plex et liste les épisodes manquants. Lancez l'analyse depuis l'Audit.</p>
          <Button onClick={() => goPage("audit")}><ListChecks className="h-3.5 w-3.5" />Ouvrir l'Audit</Button>
        </div>
      ),
    },
    {
      id: "pistes", titre: "Lire les pistes audio et sous-titres",
      etat: vide || !srv ? "off" : "todo",
      statut: "À lancer (long la première fois)",
      pourquoi: !srv ? "Connectez-vous d'abord à Plex." : "Ajoutez d'abord des séries.",
      corps: <StreamsPanel srv={srv} />,
    },
  ];
  // Dépliée d'office seulement au premier lancement (connexion, puis séries) ; ensuite, une ligne par étape.
  const auto = etapes.filter((e) => e.id === "connexion" || e.id === "series").find((e) => e.etat === "todo" || e.etat === "doing")?.id ?? null;
  const cible = ouvert === undefined ? auto : ouvert;

  return (
    <section aria-label="Mise en route" className="mb-4">
      <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wide text-zinc-400">Mise en route</h2>
      <ol className="space-y-2">
        {etapes.map((e, i) => {
          const off = e.etat === "off", isOpen = !off && cible === e.id;
          return (
            <li key={e.id} id={`etape-${e.id}`} className="scroll-mt-4">
              <div className="min-w-0 rounded-3xl bg-zinc-900/70">
                <button type="button" aria-expanded={isOpen} aria-controls={`corps-${e.id}`} aria-disabled={off || undefined}
                  onClick={() => { if (!off) setOuvert(isOpen ? null : e.id); }}
                  className={cx("flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", off ? "cursor-default" : "hover:text-[#F27D26]")}>
                  <span aria-hidden="true" className={cx("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold", e.etat === "done" ? "bg-[#F27D26] text-zinc-950" : e.etat === "off" ? "bg-zinc-800 text-zinc-500" : "bg-[#F27D26]/15 text-[#F27D26]")}>
                    {e.etat === "done" ? <Check className="h-4 w-4" /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cx("block text-sm font-semibold", off ? "text-zinc-400" : "text-zinc-100")}>{e.titre}</span>
                    <span className={cx("block text-xs text-zinc-400", !isOpen && "truncate")}>
                      <span className="sr-only">{e.etat === "done" ? "Fait : " : off ? "Inactive : " : "À faire : "}</span>{off ? e.pourquoi : e.statut}
                    </span>
                  </span>
                  {!off && <ChevronDown aria-hidden="true" className={cx("h-4 w-4 shrink-0 text-zinc-400 transition-transform motion-reduce:transition-none", isOpen && "rotate-180")} />}
                </button>
                {isOpen && <div id={`corps-${e.id}`} className="px-3 pb-3 pt-1">{e.corps}</div>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
