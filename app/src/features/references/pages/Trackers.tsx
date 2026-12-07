import { lienSur } from "../../../shared/lien-sur";
import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, CircleSlash, Database, ExternalLink, FileText, Film, KeyRound, Library as LibIcon, Plus, PlusCircle, RefreshCw, Save, Trash2, Tv } from "lucide-react";
import { api, type ApiKey, type SourceInfo } from "../../../shared/api";
import { PAGE_NAMES, dbDate, serviceLabel, whenLabel } from "../../../shared/labels";
import { Badge, Button, Card, Empty, ErrorBox, Info, Input, Loading, PageTitle, ProgressBar, Select, errText, useAsync, useDialog, useProgress } from "../../../shared/ui";

const USAGES: [string, string][] = [["primary_tracker_library", PAGE_NAMES.library], ["primary_tracker_agenda", PAGE_NAMES.agenda], ["primary_tracker_audit", PAGE_NAMES.audit]];
const TRACKERS = ["plex", "tvmaze", "betaseries"];
const SERVICES = ["betaseries", "tvmaze", "tmdb", "tvdb", "trakt"];

export default function Trackers() {
  const keys = useAsync(api.keys);
  const settings = useAsync(api.settings);
  const { notify, confirm } = useDialog();
  const [syncing, setSyncing] = useState<string | null>(null);
  const bars = useProgress(!!syncing, (k) => /^(tvmaze|betaseries)-/.test(k));

  const setSetting = async (k: string, v: string) => {
    try { await api.saveSettings({ [k]: v }); settings.setData((s) => ({ ...(s ?? {}), [k]: v })); notify("Réglage enregistré"); } catch (e) { notify(errText(e), "err"); }
  };
  const sync = async (service: string, module: "library" | "agenda" | "audit") => {
    setSyncing(`${service}-${module}`);
    try { await api.syncService(service, module); notify(`Mise à jour ${serviceLabel(service)} (${PAGE_NAMES[module]}) terminée`); keys.reload(); } catch (e) { notify(errText(e), "err"); } finally { setSyncing(null); }
  };
  const remove = async (k: ApiKey) => {
    if (!(await confirm({ title: "Supprimer la clé", message: `Supprimer la clé « ${serviceLabel(k.service)} » ?`, confirmLabel: "Supprimer", danger: true }))) return;
    try { await api.deleteKey(k.service); keys.reload(); } catch (e) { notify(errText(e), "err"); }
  };

  return (
    <>
      <PageTitle title={PAGE_NAMES.trackers} />
      <p className="mb-4 text-sm text-zinc-300">Sites, API et bases qui identifient et qualifient vos séries Plex.</p>
      <References />
      <h2 className="mb-3 mt-6 flex items-center gap-2 text-sm font-bold text-zinc-100"><KeyRound className="h-4 w-4 text-[#F27D26]" aria-hidden="true" />Réglages et clés</h2>
      <div className="space-y-4">
        <Card>
          <h2 className="mb-3 flex items-center gap-1.5 font-bold">Tracker principal par usage<Info sujet="Source principale">Pour la Bibliothèque, le Planning et l'Audit, choisissez le site utilisé en premier pour connaître les dates de sortie.</Info></h2>
          {settings.loading && <Loading />}
          {settings.error && <ErrorBox error={settings.error} retry={settings.reload} />}
          {settings.data && (
            <div className="grid gap-3 sm:grid-cols-3">
              {USAGES.map(([k, l]) => (
                <label key={k} className="text-xs text-zinc-400">{l}
                  <Select className="mt-1 w-full" value={settings.data![k] || "plex"} onChange={(e) => setSetting(k, e.target.value)}>
                    {TRACKERS.map((t) => <option key={t} value={t}>{serviceLabel(t)}</option>)}
                  </Select>
                </label>
              ))}
            </div>
          )}
        </Card>

        {bars.map(([k, s]) => <div key={k}><ProgressBar value={s.current} max={s.total} label={s.label?.replace(/\b(plex|tvmaze|betaseries)\b/g, serviceLabel).replace("Agenda", PAGE_NAMES.agenda)} /></div>)}
        {keys.loading && <Loading />}
        {keys.error && <ErrorBox error={keys.error} retry={keys.reload} />}
        {keys.data && !keys.data.length && <Empty>Aucune clé enregistrée. Utilisez « Ajouter un tracker » ci-dessous.</Empty>}
        <div className="grid gap-4 md:grid-cols-2">
          {keys.data?.map((k) => <KeyCard key={k.service} k={k} onSaved={keys.reload} onDelete={() => remove(k)} />)}
        </div>
        <NewKey existing={keys.data?.map((k) => k.service) ?? []} onSaved={keys.reload} />

        <Card>
          <h2 className="mb-3 font-bold">Mise à jour par service</h2>
          <div className="space-y-2">
            {["tvmaze", "betaseries"].map((s) => (
              <div key={s} className="flex flex-wrap items-center gap-2">
                <span className="w-24 font-semibold">{serviceLabel(s)}</span>
                {(["library", "agenda", "audit"] as const).map((m) => (
                  <Button key={m} disabled={!!syncing} onClick={() => sync(s, m)}>
                    <RefreshCw className={syncing === `${s}-${m}` ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />{PAGE_NAMES[m]}
                  </Button>
                ))}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}

function KeyCard({ k, onSaved, onDelete }: { k: ApiKey; onSaved: () => void; onDelete: () => void }) {
  const { notify } = useDialog();
  const [key, setKey] = useState(k.api_key);
  const [secret, setSecret] = useState(k.secret_key);
  useEffect(() => { setKey(k.api_key); setSecret(k.secret_key); }, [k.api_key, k.secret_key]);
  const save = async () => {
    try {
      // Une valeur inchangée (masquée) est renvoyée telle quelle : le serveur la conserve.
      await api.saveKey(k.service, key, secret || undefined); notify("Clé enregistrée"); onSaved();
    } catch (e) { notify(errText(e), "err"); }
  };
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 font-bold">{serviceLabel(k.service)}<Info sujet={`Clé ${serviceLabel(k.service)}`}>BetaSeries demande une clé pour fonctionner ; TVMaze n'en demande pas. La clé reste sur votre ordinateur et s'affiche masquée.</Info></h3>
        <Badge tone={k.stats.sync_ok ? "green" : "orange"}>{k.stats.linked}/{k.stats.total} liées</Badge>
      </div>
      <div className="space-y-2">
        <label className="block text-xs text-zinc-400">Clé API<Input className="mt-1" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} onFocus={(e) => e.target.select()} /></label>
        <label className="block text-xs text-zinc-400">Clé secrète<Input className="mt-1" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} onFocus={(e) => e.target.select()} /></label>
      </div>
      <div className="mt-3 flex justify-between">
        <Button variant="primary" onClick={save}><Save className="h-3.5 w-3.5" />Enregistrer</Button>
        <Button variant="danger" aria-label={`Supprimer la clé ${serviceLabel(k.service)}`} onClick={onDelete}><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>
    </Card>
  );
}

function NewKey({ existing, onSaved }: { existing: string[]; onSaved: () => void }) {
  const { notify } = useDialog();
  const [open, setOpen] = useState(false);
  const [service, setService] = useState(SERVICES.find((s) => !existing.includes(s)) || "betaseries");
  const [key, setKey] = useState("");
  const save = async () => {
    try { await api.saveKey(service, key.trim()); setKey(""); setOpen(false); notify("Clé ajoutée"); onSaved(); } catch (e) { notify(errText(e), "err"); }
  };
  if (!open) return <div><Button onClick={() => setOpen(true)} aria-expanded="false"><Plus className="h-3.5 w-3.5" />Ajouter un tracker</Button></div>;
  return (
    <Card>
      <h2 className="mb-3 font-bold">Ajouter un tracker</h2>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (key.trim()) save(); }}>
        <Select aria-label="Service" value={service} onChange={(e) => setService(e.target.value)}>{SERVICES.map((s) => <option key={s} value={s}>{serviceLabel(s)}</option>)}</Select>
        <Input autoFocus className="min-w-48 flex-1" aria-label="Clé API" autoComplete="off" placeholder="Clé API" value={key} onChange={(e) => setKey(e.target.value)} />
        <Button variant="primary" type="submit" disabled={!key.trim()}>Ajouter</Button>
        <Button onClick={() => setOpen(false)}>Annuler</Button>
      </form>
    </Card>
  );
}

// ---------- Liste des référentiels ----------
const GROUPS: { key: string; title: string; sub: string; states: SourceInfo["state"][]; icon: typeof Tv; tone: string }[] = [
  { key: "used", title: "Utilisés", sub: "déjà branchés dans Sérialis", states: ["active", "désactivée"], icon: BadgeCheck, tone: "text-green-400" },
  { key: "free", title: "Disponibles sans compte", sub: "gratuits, pas encore branchés", states: ["disponible"], icon: PlusCircle, tone: "text-sky-300" },
  { key: "out", title: "Écartés", sub: "compte requis ou conditions inconnues", states: ["écartée"], icon: CircleSlash, tone: "text-zinc-300" },
];
const STATE: Record<SourceInfo["state"], { label: string; cls: string }> = {
  active: { label: "Actif", cls: "bg-green-500/15 text-green-300" },
  "désactivée": { label: "Désactivé", cls: "bg-zinc-700/60 text-zinc-200" },
  disponible: { label: "Disponible", cls: "bg-sky-500/15 text-sky-200" },
  "écartée": { label: "Écarté", cls: "bg-zinc-800 text-zinc-300" },
};
const ROLE_ICON: Record<SourceInfo["role"], typeof Tv> = { "dates et épisodes": Tv, identifiants: Database, "bibliothèque": LibIcon };

/** Tous les sites, API et bases d'identification : utilisés, disponibles sans compte, écartés. */
function References() {
  const src = useAsync(api.sources);
  const [open, setOpen] = useState<Record<string, boolean>>({ used: true, free: true, out: false });
  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, list: (src.data ?? []).filter((x) => g.states.includes(x.state)) })), [src.data]);
  if (src.loading && !src.data) return <Loading />;
  if (!src.data) return <p role="status" className="rounded-2xl bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300">Liste indisponible : le serveur n'est pas encore à jour.</p>;
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title} className="rounded-2xl bg-zinc-900/60 p-3">
          <h2>
            <button type="button" aria-expanded={!!open[g.key]} onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">
              <g.icon className={`h-5 w-5 shrink-0 ${g.tone}`} aria-hidden="true" />
              <span className="min-w-0 flex-1"><span className={`text-sm font-bold ${g.tone}`}>{g.title}</span><span className="ml-2 text-xs font-normal text-zinc-400 max-[479px]:block max-[479px]:ml-0">{g.sub}</span></span>
              <span className="rounded-full bg-zinc-800 px-2 text-xs font-bold leading-5 tabular-nums text-zinc-100">{g.list.length}</span>
              <span aria-hidden="true" className={`text-zinc-400 transition-transform motion-reduce:transition-none ${open[g.key] ? "rotate-90" : ""}`}>›</span>
            </button>
          </h2>
          {open[g.key] && <ul className="mt-2 grid grid-cols-1 gap-2 min-[700px]:grid-cols-2 min-[1280px]:grid-cols-3">{g.list.map((x) => <RefCard key={x.id} x={x} />)}</ul>}
        </section>
      ))}
    </div>
  );
}

function RefCard({ x }: { x: SourceInfo }) {
  const Icon = ROLE_ICON[x.role] ?? FileText, st = STATE[x.state];
  const info: [string, string][] = [
    ["Compte", x.account ? (x.key === "requise" ? "requis (clé)" : "requis") : "aucun"],
    ...(x.limits ? [["Limite", x.limits] as [string, string]] : []),
    ...(x.licence ? [["Licence", x.licence] as [string, string]] : []),
    ...(x.updatedAt ? [["Copie locale", whenLabel(dbDate(x.updatedAt))] as [string, string]] : []),
  ];
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-xl bg-zinc-950/60 p-3">
      <div className="flex items-start gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-800"><Icon className="h-4 w-4 text-[#F27D26]" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1"><h3 className="break-words text-sm font-bold text-zinc-100">{x.name}</h3><p className="text-xs text-zinc-400">{x.role}</p></div>
        <span className={`shrink-0 rounded-full px-2 text-xs leading-5 ${st.cls}`}>{st.label}</span>
      </div>
      <p className="text-xs leading-5 text-zinc-300">{x.note}</p>
      <ul className="flex flex-wrap gap-1" aria-label="Couvre">{x.covers.map((c) => <li key={c} className="inline-flex items-center gap-1 rounded-full bg-zinc-800 px-2 text-xs leading-5 text-zinc-200">{c === "films" ? <Film className="h-3 w-3" aria-hidden="true" /> : <Tv className="h-3 w-3" aria-hidden="true" />}{c}</li>)}</ul>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">{info.map(([k, v]) => <div key={k} className="contents"><dt className="text-zinc-400">{k}</dt><dd className="min-w-0 break-words text-zinc-200">{v}</dd></div>)}</dl>
      <div className="mt-auto flex items-center gap-3 pt-1">
        {x.linked > 0 && <span className="text-xs text-zinc-300"><b className="text-sm tabular-nums text-[#F27D26]">{x.linked}</b> {x.linked > 1 ? "séries" : "série"}{x.id === "fribb" ? " retrouvées" : x.id === "plex" ? " suivies" : x.linked > 1 ? " reliées" : " reliée"}</span>}
        <a href={lienSur(x.url)} target="_blank" rel="noopener noreferrer" aria-label={`Page officielle de ${x.name}`} className="ml-auto inline-flex min-h-9 items-center gap-1 text-xs text-zinc-300 hover:text-[#F27D26] tel:min-h-11">Page officielle<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>
      </div>
    </li>
  );
}
