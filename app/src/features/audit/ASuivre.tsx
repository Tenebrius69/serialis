import { useMemo, useState } from "react";
import { CalendarClock, Download, Eye } from "lucide-react";
import { api, type Show } from "../../shared/api";
import { Empty, ErrorBox, Info, Loading, cx, useAsync } from "../../shared/ui";
import { StateDot, TONIGHT_TITLE, episodesDe, sod, tonightOf, type TonightKey } from "../planning/PlanningParts";

const ICONES: Record<TonightKey, typeof Eye> = { watch: Eye, fetch: Download, soon: CalendarClock };
const quand = (d: Date | null, today: Date) => {
  if (!d) return "";
  const j = Math.round((sod(d).getTime() - today.getTime()) / 86400000);
  return j === 0 ? "aujourd'hui" : j === -1 ? "hier" : j === 1 ? "demain" : j < 0 ? `il y a ${-j} jours` : `dans ${j} jours`;
};

/** Audit, rubrique « À suivre » : à regarder, à récupérer et à venir (anciens boutons du Planning), avec la liste de la catégorie choisie. */
export function ASuivre({ lib, onSheet }: { lib: Show[] | null; onSheet: (id: number) => void }) {
  const agenda = useAsync(api.agenda);
  const today = useMemo(() => sod(new Date()), []);
  const data = useMemo(() => tonightOf(episodesDe(agenda.data, lib), today), [agenda.data, lib, today]);
  const keys: TonightKey[] = data.seen ? ["watch", "fetch", "soon"] : ["fetch", "soon"];
  const [choix, setChoix] = useState<TonightKey | null>(null);
  const actif = choix ?? keys.find((k) => data[k].length) ?? keys[0];
  const parCle = useMemo(() => new Map((lib ?? []).map((s) => [s.rating_key, s.id])), [lib]);
  if (agenda.loading && !agenda.data) return <Loading />;
  if (agenda.error) return <ErrorBox error={agenda.error} retry={agenda.reload} />;
  const liste = data[actif];
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="À suivre" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${keys.length}, minmax(0, 1fr))` }}>
        {keys.map((k) => {
          const I = ICONES[k], n = data[k].length, on = k === actif;
          return (
            <button key={k} type="button" role="tab" aria-selected={on} onClick={() => setChoix(k)}
              className={cx("flex min-h-20 flex-col items-start justify-between rounded-3xl p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]", on ? "bg-[#F27D26]/15 ring-2 ring-[#F27D26]" : "bg-zinc-900/70 hover:bg-zinc-900")}>
              <I className={cx("h-5 w-5", n ? "text-[#F27D26]" : "text-zinc-500")} />
              <span><b className={cx("block text-2xl tabular-nums", n ? "text-zinc-50" : "text-zinc-500")}>{n}</b><span className="text-xs text-zinc-300">{TONIGHT_TITLE[k]}</span></span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2 px-1">
        <h2 className="text-sm font-bold text-zinc-100">{TONIGHT_TITLE[actif]} ({liste.length})</h2>
        <Info sujet="À suivre">
          <p><b className="text-zinc-100">À regarder</b> : diffusés ces 7 derniers jours (aujourd'hui compris), présents dans Plex et pas encore vus. <b className="text-zinc-100">À récupérer</b> : diffusés ces 7 derniers jours, pas encore dans Plex. <b className="text-zinc-100">À venir</b> : les 7 prochains jours.</p>
          <p className="mt-1.5">Les compteurs portent sur toutes vos séries suivies. Le statut « vu » date de la dernière lecture de Plex.</p>
        </Info>
      </div>
      {!liste.length ? <Empty>Rien dans « {TONIGHT_TITLE[actif]} » pour l'instant.</Empty> : (
        <ul className="space-y-1.5">
          {liste.map((e) => {
            const id = parCle.get(e.it.ratingKey);
            return (
              <li key={e.uid}>
                <button type="button" disabled={id === undefined} onClick={() => id !== undefined && onSheet(id)}
                  className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl bg-zinc-900/70 p-2.5 text-left hover:ring-1 hover:ring-[#F27D26]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F27D26] disabled:opacity-60">
                  {e.it.thumb ? <img src={e.it.thumb} alt="" loading="lazy" decoding="async" className="h-14 w-10 rounded-lg object-cover" /> : <div className="h-14 w-10 rounded-lg bg-zinc-800" />}
                  <StateDot state={e.state} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{e.it.showTitle}</span>
                    <span className="block truncate text-xs text-zinc-400">{e.code} · {quand(e.d, today)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
