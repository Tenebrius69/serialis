import { Fragment, useEffect, useRef, useState } from "react";
import { Check, ExternalLink, LogIn, LogOut, Plus, RefreshCw, ScanLine, Server, SlidersHorizontal, CheckSquare, Square } from "lucide-react";
import { plural, texteAmi } from "../../shared/labels";
import { api, enActivite, type PlexItem, type PlexSection, type ServeurPartage, type Srv } from "../../shared/api";
import { Badge, Button, cx, Disclosure, Empty, ErrorBox, Info, Input, Loading, Modal, Select, errText, loadLS, saveLS, useAsync, useDialog, usePlexConn } from "../../shared/ui";

/** Attente d'une autorisation Plex : interroge le code toutes les 2 s (et dès le retour sur la page), 15 min au plus. */
function usePinWatch(onToken: (t: string) => void) {
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const test = useRef<(() => void) | null>(null);
  const done = useRef(onToken); done.current = onToken;
  const stop = () => { if (timer.current) clearInterval(timer.current); timer.current = null; test.current = null; };
  const watch = (id: number, onEnd: () => void) => {
    stop();
    const fin = Date.now() + 15 * 60_000;
    let enCours = false;
    const f = async () => {
      if (Date.now() > fin) { stop(); onEnd(); return; }
      if (enCours) return;
      enCours = true;
      try { const r = await api.plexPinCheck(id); if (r.authToken && test.current === f) { stop(); done.current(r.authToken); } } catch { /* nouvelle tentative au prochain tour */ } finally { enCours = false; }
    };
    test.current = f; timer.current = setInterval(f, 2000);
  };
  useEffect(() => {
    const v = () => { if (document.visibilityState === "visible") test.current?.(); };
    document.addEventListener("visibilitychange", v);
    return () => { document.removeEventListener("visibilitychange", v); stop(); };
  }, []);
  return { watch, stop };
}

/** Bouton unique : ouvre la fenêtre officielle de Plex ; Sérialis ne voit jamais le mot de passe. */
function PlexLoginButton({ label, onToken }: { label: string; onToken: (t: string) => void }) {
  const [etat, setEtat] = useState<"repos" | "attente">("repos");
  const [lien, setLien] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const fen = useRef<Window | null>(null);
  const { watch, stop } = usePinWatch((t) => { try { fen.current?.close(); } catch { /* fenêtre d'une autre origine */ } setEtat("repos"); setLien(null); onToken(t); });
  const start = async () => {
    setErr(null); setLien(null);
    // Ouverte dans le geste (sinon bloquée), puis détachée de Sérialis avant d'aller chez Plex.
    const w = window.open("about:blank", "_blank", "popup,width=520,height=720");
    if (w) { try { w.opener = null; } catch { /* déjà détachée */ } }
    fen.current = w; setEtat("attente");
    try {
      const p = await api.plexPin(true);
      if (!p.authUrl?.startsWith("https://app.plex.tv/auth#")) throw new Error("Réponse inattendue de plex.tv");
      if (w && !w.closed) w.location.replace(p.authUrl);
      setLien(p.authUrl);
      watch(p.id, () => { setEtat("repos"); setLien(null); setErr("Connexion non terminée : recommencez."); });
    } catch (e) { try { w?.close(); } catch { /* rien */ } setEtat("repos"); setErr(errText(e)); }
  };
  const cancel = () => { stop(); try { fen.current?.close(); } catch { /* rien */ } setEtat("repos"); setLien(null); };
  return (
    <div className="space-y-3">
      {etat === "repos" ? <Button variant="primary" onClick={start}><LogIn className="h-3.5 w-3.5" />{label}</Button> : (
        <div className="space-y-2">
          <Loading label="Terminez la connexion dans la fenêtre Plex…" />
          <div className="flex flex-wrap items-center gap-2">
            {lien && <a href={lien} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-[#F27D26]/15 px-4 text-xs font-semibold text-[#F27D26] hover:bg-[#F27D26]/25">Ouvrir la fenêtre Plex</a>}
            <Button onClick={cancel}>Annuler</Button>
          </div>
        </div>
      )}
      {err && <ErrorBox error={err} />}
    </div>
  );
}

/** Connexion à Plex (étape 1 du parcours d'Outils) : une fois pour tous les appareils ; serveur retrouvé tout seul, puis mise à jour avec cette autorisation. */
export function PlexConnection({ onSynced }: { onSynced?: () => void }) {
  const { conn, update, srv } = usePlexConn();
  const [jeton, setJeton] = useState<string | null>(null); // gardé le temps de la connexion, jamais mémorisé
  const [phase, setPhase] = useState<"" | "serveur" | "maj">("");
  const [choix, setChoix] = useState<{ id: string; name: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { notify, confirm } = useDialog();

  const majDepuisPlex = async (s: Srv) => {
    setPhase("maj");
    try {
      const r = await api.syncIncremental(s);
      notify(`Mise à jour depuis Plex : ${plural(r.added, "nouvelle")}, ${plural(r.modified, "modifiée")}, ${plural(r.removed, "disparue")}`);
      onSynced?.();
    } catch (e) { const m = `Connecté, mais la mise à jour a échoué : ${errText(e)}`; setErr(m); notify(m, "err"); } finally { setPhase(""); } // l'étape peut s'être repliée : message global aussi
  };
  const relie = async (name: string, source: number) => {
    const s = { source }; // adresse et jeton restent côté Sérialis
    setJeton(null); setChoix(null); setErr(null);
    update({ serverName: name, ...s });
    notify(`Connecté à ${name} : mise à jour en cours…`);
    await majDepuisPlex(s);
  };
  const connecter = async (token: string, id?: string) => {
    setJeton(token); setErr(null); setChoix(null); setPhase("serveur");
    try {
      const r = await api.plexConnect(token, id);
      if (r.choices) { setChoix(r.choices); setPhase(""); return; }
      if (!r.server) throw new Error("Réponse inattendue");
      api.plexUser(token).then((u) => { const nom = u.username || u.title; if (nom) update({ user: nom }); }).catch(() => { /* nom facultatif */ });
      await relie(r.server.name, r.server.source);
    } catch (e) { setErr(errText(e)); setPhase(""); }
  };
  const deconnecter = async () => {
    if (!(await confirm({ title: "Se déconnecter de Plex", message: "Sérialis oublie l'autorisation, pour tous vos appareils : plus de mise à jour ni de lecture jusqu'à la prochaine connexion. Vos séries restent.", confirmLabel: "Se déconnecter" }))) return;
    try { await api.plexDisconnect(); setJeton(null); setChoix(null); setErr(null); update(null); } catch (e) { notify(errText(e), "err"); }
  };

  const occupe = phase === "serveur" ? "Recherche de votre serveur…" : phase === "maj" ? "Mise à jour depuis Plex…" : null;
  return (
    <div className="space-y-3">
      {occupe && <Loading label={occupe} />}
      {err && <ErrorBox error={err} retry={jeton ? () => connecter(jeton) : srv ? () => { setErr(null); majDepuisPlex(srv); } : undefined} />}
      {choix && jeton && (
        <div className="rounded-2xl bg-zinc-950/60 p-3">
          <h2 className="mb-2 font-bold">Quel serveur suivre ?</h2>
          <div className="flex flex-wrap gap-2">{choix.map((c) => <Button key={c.id} variant="primary" onClick={() => connecter(jeton, c.id)}><Server className="h-3.5 w-3.5" />{c.name}</Button>)}</div>
        </div>
      )}
      {srv ? !phase && (
        <div className="space-y-3 rounded-2xl bg-zinc-950/60 p-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 shrink-0 text-[#F27D26]" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-xs text-zinc-300">Connecté{conn.user ? <> (<span className="font-semibold text-zinc-100">{conn.user}</span>)</> : ""} · serveur <span className="font-semibold text-zinc-100">{conn.serverName}</span>, pour tous vos appareils</span>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <PlexLoginButton label="Se reconnecter" onToken={(t) => connecter(t)} />
            <Button onClick={deconnecter}><LogOut className="h-3.5 w-3.5" />Déconnexion</Button>
          </div>
        </div>
      ) : !phase && !choix && <Login onToken={(t) => connecter(t)} />}
    </div>
  );
}

function Login({ onToken }: { onToken: (t: string) => void }) {
  const [pin, setPin] = useState<{ id: number; code: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { watch } = usePinWatch(onToken);
  const [copie, setCopie] = useState(false);
  const copier = async () => { if (!pin) return; try { await navigator.clipboard.writeText(pin.code); setCopie(true); setTimeout(() => setCopie(false), 2000); } catch { /* copie impossible : le code reste affiché */ } };
  const start = async () => {
    setErr(null);
    try { const p = await api.plexPin(); setPin(p); watch(p.id, () => { setPin(null); setErr("Code expiré : recommencez."); }); } catch (e) { setErr(errText(e)); }
  };
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-zinc-950/60 p-3 tel:p-4">
        <p className="mb-3 text-xs text-zinc-400">Connectez-vous dans la fenêtre de Plex. Plex y affiche une alerte avec l'adresse Internet de Sérialis : c'est normal si c'est la vôtre. Sérialis ne voit jamais votre mot de passe ; l'autorisation donnée sert ensuite à toutes les mises à jour.</p>
        <PlexLoginButton label="Se connecter avec Plex" onToken={onToken} />
      </div>
      <Disclosure title="Autre méthode" hint="Code et lien plex.tv/link">
        <div>
          <div>
            <h2 className="mb-1 font-bold">Connexion par code</h2>
            <p className="mb-3 text-xs text-zinc-400">À utiliser si la fenêtre de Plex ne s'ouvre pas. Le code peut être saisi depuis n'importe quel appareil connecté à votre compte Plex.</p>
            <ol className="space-y-3 text-xs">
              <li className="flex gap-3">
                <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F27D26]/15 font-bold text-[#F27D26]">1</span>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="pt-1 text-zinc-200">Obtenez un code (valable 15 minutes).</p>
                  {pin ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span aria-live="polite" aria-label={`Code : ${pin.code.split("").join(" ")}`} className="rounded-2xl bg-[#F27D26]/15 px-4 py-2 font-bold tracking-[0.3em] text-2xl text-[#F27D26]">{pin.code}</span>
                      <Button onClick={copier}>{copie ? "Copié" : "Copier"}</Button>
                      <Button onClick={start}>Nouveau code</Button>
                    </div>
                  ) : <Button variant="primary" onClick={start}>Obtenir un code</Button>}
                </div>
              </li>
              <li className="flex gap-3">
                <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F27D26]/15 font-bold text-[#F27D26]">2</span>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="pt-1 text-zinc-200">Ouvrez la page de Plex, connectez-vous si besoin, puis saisissez le code.</p>
                  <a href="https://www.plex.tv/link" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-zinc-800 px-4 font-semibold text-zinc-100 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]"><ExternalLink className="h-3.5 w-3.5" />Ouvrir plex.tv/link</a>
                </div>
              </li>
              <li className="flex gap-3">
                <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F27D26]/15 font-bold text-[#F27D26]">3</span>
                <div className="min-w-0 flex-1 pt-1">{pin ? <Loading label="Revenez ici : Sérialis termine tout seul dès que Plex a validé le code…" /> : <p className="text-zinc-400">Revenez ici : Sérialis termine tout seul.</p>}</div>
              </li>
            </ol>
          </div>
        </div>
      </Disclosure>
      {err && <ErrorBox error={err} />}
    </div>
  );
}

/** Ajout de séries depuis Plex (panneau « Ajouter depuis Plex » de la Bibliothèque) : sections, recherche dans la liste, cases, ajout groupé, scans. */
type Entree = PlexItem & { amiId?: string; sec?: string; chez?: string; rk?: string; suivie?: boolean };
type Groupe = { id: string; nom: string; raison?: string; sections: { cle: string; title: string }[] };
const RAISONS: Record<string, string> = { acces_perdu: "accès perdu", pause: "en pause", retire: "retiré" };
const estAmi = (k: string) => k.startsWith("a:");

export function PlexBrowser({ srv, amis = [], onAdded }: { srv: Srv | null; amis?: ServeurPartage[]; onAdded?: () => void }) {
  const { notify } = useDialog();
  const sections = useAsync(() => (srv ? api.plexSections(srv) : Promise.resolve([] as PlexSection[])), [srv?.source]);
  const amiSecs = useAsync(() => Promise.all(amis.map((a) => (a.state === "actif"
    ? api.amiBibliotheques(a.clientIdentifier).then((d) => ({ id: a.clientIdentifier, d, err: "" }), (e) => ({ id: a.clientIdentifier, d: [] as { key: string; title: string }[], err: errText(e) }))
    : Promise.resolve({ id: a.clientIdentifier, d: [] as { key: string; title: string }[], err: "" })))), [amis.map((a) => a.clientIdentifier + a.state).join()]);
  const [feuille, setFeuille] = useState(false);
  const [tronques, setTronques] = useState<Set<string>>(new Set());
  const groupes: Groupe[] = [
    ...(srv ? [{ id: "moi", nom: "Mon Plex", sections: (sections.data ?? []).map((x) => ({ cle: x.key, title: x.title })) }] : []),
    ...amis.map((a) => {
      const r = amiSecs.data?.find((x) => x.id === a.clientIdentifier);
      const raison = a.state !== "actif" ? (RAISONS[a.state ?? ""] ?? "indisponible") : r?.err ? "injoignable" : "";
      return { id: a.clientIdentifier, nom: texteAmi(a.name), raison, sections: (r?.d ?? []).map((x) => ({ cle: `a:${a.clientIdentifier}:${x.key}`, title: texteAmi(x.title) })) };
    }),
  ];
  // Plusieurs bibliothèques à la fois : leurs séries sont réunies dans une seule liste.
  const [choisies, setChoisies] = useState<string[]>([]);
  const [lu, setLu] = useState<Record<string, Entree[] | "…" | { err: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const inLib = useAsync(api.library);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number; failed: string[]; running: boolean } | null>(null);
  const stopBulk = useRef(false);
  const [sort, setSortState] = useState<string>(() => { const v = loadLS<string>("psp.plexbrowser.sort", "year-desc"); return ["year-desc", "year-asc", "title-asc", "title-desc"].includes(v) ? v : "year-desc"; });
  const setSort = (v: string) => { setSortState(v); saveLS("psp.plexbrowser.sort", v); };
  const [yearF, setYearF] = useState("");
  const [q, setQ] = useState("");
  const [hideAdded, setHideAdded] = useState(false);
  const [limit, setLimit] = useState(120);
  // Après un scan : seules les séries qui ont du nouveau restent dans la liste (nouvelle série, ou N nouveaux épisodes).
  const [nouveautes, setNouveautes] = useState<Map<string, string> | null>(null);
  // Pendant la vérification : séries déjà retirées (sans nouveauté) et avancement.
  const [retirees, setRetirees] = useState<Set<string> | null>(null);
  const [verif, setVerif] = useState<{ fait: number; total: number } | null>(null);
  const [etiq, setEtiq] = useState<Map<string, string> | null>(null); // étiquettes visibles dès qu'une nouveauté est repérée
  const [options, setOptions] = useState(false); // téléphone en portrait : tri et filtres repliés
  const nOptions = (yearF ? 1 : 0) + (hideAdded ? 1 : 0);

  /** Séries d'une section d'ami (500 au plus côté serveur), avec leur état « déjà choisie ». */
  const lireAmi = async (cle: string): Promise<Entree[]> => {
    const [, id, ...r] = cle.split(":"), sec = r.join(":");
    const a = amis.find((x) => x.clientIdentifier === id);
    const chez = texteAmi(a?.owner || a?.name || "un ami");
    const d = await api.amiSeries(id, sec);
    setTronques((t) => { const n = new Set(t); if (d.tronque) n.add(cle); else n.delete(cle); return n; });
    return d.series.map((x) => ({ ratingKey: `a:${id}:${x.ratingKey}`, rk: x.ratingKey, title: texteAmi(x.title), year: x.year, episodes: x.episodes, amiId: id, sec, chez, suivie: x.choisie }));
  };
  const charger = async (cle: string) => {
    setLu((l) => ({ ...l, [cle]: "…" }));
    try { const r: Entree[] = estAmi(cle) ? await lireAmi(cle) : await api.plexItems(srv!, cle); setLu((l) => ({ ...l, [cle]: r })); } catch (e) { setLu((l) => ({ ...l, [cle]: { err: errText(e) } })); }
  };
  const basculer = (cle: string) => {
    const dedans = choisies.includes(cle);
    setChoisies((c) => (dedans ? c.filter((k) => k !== cle) : [...c, cle])); setYearF(""); setLimit(120); setNouveautes(null); setBilan(null);
    if (!dedans && (lu[cle] === undefined || typeof lu[cle] === "object" && !Array.isArray(lu[cle]))) charger(cle);
  };
  const nomSection = (k: string) => groupes.flatMap((g) => g.sections).find((s) => s.cle === k)?.title ?? "";
  const plusieurs = choisies.length > 1;
  const enCours = choisies.some((k) => lu[k] === "…");
  const erreurs = choisies.flatMap((k) => { const v = lu[k]; return v && typeof v === "object" && !Array.isArray(v) ? [{ k, err: v.err }] : []; });
  const sectionDe = new Map<string, string>();
  const items: Entree[] | null = !choisies.length || (enCours && !choisies.some((k) => Array.isArray(lu[k]))) ? null
    : choisies.flatMap((k) => { const v = lu[k]; return Array.isArray(v) ? v.filter((i) => !sectionDe.has(i.ratingKey) && !!sectionDe.set(i.ratingKey, nomSection(k))) : []; });
  const suivies = new Set(Object.values(lu).flatMap((v) => (Array.isArray(v) ? v.filter((i) => i.suivie).map((i) => i.ratingKey) : [])));
  const has = (k: string) => added.has(k) || suivies.has(k) || !!inLib.data?.some((s) => !s.partage && s.rating_key === k);
  /** Séries d'amis : une requête par section (ajout seul, rien n'est retiré), puis la synchro une seule fois à la fin. */
  const ajouterAmis = async (l: Entree[], fait: (n: Entree[], ok: boolean) => void) => {
    const parSection = new Map<string, Entree[]>();
    for (const i of l) { const c = `${i.amiId}|${i.sec}`; parSection.set(c, [...(parSection.get(c) ?? []), i]); }
    let reussi = 0;
    for (const g of parSection.values()) {
      try { await api.amiChoisirSeries(g[0].amiId!, g[0].sec!, g.map((i) => i.rk!), []); reussi += g.length; fait(g, true); } catch { fait(g, false); }
    }
    if (reussi) await api.syncAmis();
  };
  const add = async (i: Entree) => {
    setBusy(i.ratingKey);
    try {
      if (i.amiId) {
        let ok = true;
        await ajouterAmis([i], (_g, r) => { ok = r; });
        if (!ok) throw new Error("L'ajout a échoué chez cet ami.");
      } else await api.addShow({ rating_key: i.ratingKey, title: i.title, year: i.year, thumb: i.thumb, summary: i.summary, ...srv! });
      setAdded((a) => new Set(a).add(i.ratingKey)); notify(`« ${i.title} » ajoutée`); onAdded?.();
    } catch (e) { notify(errText(e), "err"); } finally { setBusy(null); }
  };
  const years = [...new Set((items ?? []).map((i) => i.year).filter((y): y is number => !!y))].sort((a, b) => b - a);
  const qn = q.trim().toLowerCase();
  const compare = (a: Entree, b: Entree) => sort.startsWith("title") ? (sort === "title-asc" ? 1 : -1) * a.title.localeCompare(b.title, "fr") : (sort === "year-asc" ? 1 : -1) * ((a.year ?? (sort === "year-asc" ? 9999 : 0)) - (b.year ?? (sort === "year-asc" ? 9999 : 0))) || a.title.localeCompare(b.title, "fr");
  const trier = (l: Entree[]) => [...l].sort(compare);
  const shown = (items ?? [])
    .filter((i) => (!nouveautes || nouveautes.has(i.ratingKey)) && (!retirees || !retirees.has(i.ratingKey)) && (!yearF || String(i.year ?? "") === yearF) && (!qn || i.title.toLowerCase().includes(qn)) && (!hideAdded || !has(i.ratingKey)))
    .sort(compare);
  const addable = shown.filter((i) => !has(i.ratingKey));
  const allSelected = addable.length > 0 && addable.every((i) => selected.has(i.ratingKey));
  const toggle = (k: string) => setSelected((cur) => { const n = new Set(cur); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(addable.map((i) => i.ratingKey)));

  /** Ajoute la sélection, 2 séries à la fois (chaque ajout interroge TVMaze : on évite de le saturer). */
  const addSelected = async () => {
    const tous = (items ?? []).filter((i) => !has(i.ratingKey) && selected.has(i.ratingKey));
    const todo = tous.filter((i) => !i.amiId), chezAmis = tous.filter((i) => i.amiId);
    if (!tous.length) return;
    stopBulk.current = false;
    const state = { done: 0, total: tous.length, failed: [] as string[], running: true };
    setBulk({ ...state });
    let next = 0;
    const worker = async () => {
      while (!stopBulk.current && next < todo.length) {
        const i = todo[next++];
        try {
          await api.addShow({ rating_key: i.ratingKey, title: i.title, year: i.year, thumb: i.thumb, summary: i.summary, ...srv! });
          setAdded((a) => new Set(a).add(i.ratingKey));
          setSelected((c) => { const n = new Set(c); n.delete(i.ratingKey); return n; });
        } catch { state.failed.push(i.title); }
        state.done++;
        setBulk({ ...state });
      }
    };
    await Promise.all([worker(), worker()]);
    if (chezAmis.length && !stopBulk.current) {
      try {
        await ajouterAmis(chezAmis, (g, ok) => {
          state.done += g.length;
          if (ok) { setAdded((a) => { const n = new Set(a); g.forEach((i) => n.add(i.ratingKey)); return n; }); setSelected((c) => { const n = new Set(c); g.forEach((i) => n.delete(i.ratingKey)); return n; }); } else state.failed.push(...g.map((i) => i.title));
          setBulk({ ...state });
        });
      } catch { state.failed.push("synchronisation des amis"); }
    }
    state.running = false;
    setBulk({ ...state });
    inLib.reload(); onAdded?.();
    notify(`${plural(state.done - state.failed.length, "série ajoutée", "séries ajoutées")}${state.failed.length ? `, ${state.failed.length} en échec` : ""}`, state.failed.length ? "err" : undefined);
  };
  /** Un seul bouton : les bibliothèques cochées, ou toutes si aucune ne l'est. */
  /**
   * Scan puis bilan : Plex scanne de son côté sans prévenir ; on attend qu'il ait fini (3 min au plus),
   * on relit les bibliothèques, on met à jour les séries suivies (sans en ajouter), puis on dit ce qui a changé.
   */
  const [bilan, setBilan] = useState<{ texte: string; rien: boolean } | null>(null);
  const [scanEnCours, setScanEnCours] = useState(false);
  const vivant = useRef(true);
  useEffect(() => () => { vivant.current = false; }, []);
  const scanner = async () => {
    const S = srv as Srv;
    const mesCh = choisies.filter((k) => !estAmi(k)), amiCh = choisies.filter(estAmi);
    setBilan(null); setNouveautes(null); setScanEnCours(true);
    if (!mesCh.length && amiCh.length) {
      // Chez un ami : jamais de scan, on relit seulement la liste des séries.
      await Promise.all(amiCh.map(charger));
      if (vivant.current) { setBilan({ rien: true, texte: "Listes relues. Aucun scan n'est lancé chez les amis." }); setScanEnCours(false); }
      return;
    }
    void Promise.all(amiCh.map(charger));
    const cibles = mesCh.length ? mesCh : (sections.data ?? []).map((s) => s.key);
    const noms = mesCh.length ? mesCh.map(nomSection).join(", ") : "toutes les bibliothèques";
    try {
      await enActivite(`Plex scanne ${noms}…`, async () => {
        // État avant le scan (relu au besoin) : sert à repérer ce qui apparaît.
        const lire = (k: string) => api.plexItems(S, k).then((r) => [k, r] as const).catch(() => [k, null] as const);
        const avantListes = await Promise.all(cibles.map((k) => (Array.isArray(lu[k]) ? Promise.resolve([k, lu[k] as Entree[]] as const) : lire(k))));
        const avant = new Map<string, number>();
        for (const [, r] of avantListes) for (const i of r ?? []) avant.set(i.ratingKey, i.episodes ?? 0);
        if (mesCh.length) await Promise.all(mesCh.map((k) => api.plexScan(k, S))); else await api.plexScanAll(S);
        const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
        setLu((l) => { const n = { ...l }; for (const [k, r] of avantListes) if (r) n[k] = r; return n; });
        if (!choisies.length) setChoisies(cibles);
        setYearF(""); setQ(""); setHideAdded(false);
        // Pendant le scan : les séries sont vérifiées par lots de 6 ; un lot sans nouveauté sort aussitôt de la liste.
        const neuf = new Map<string, string>(), sortie = new Set<string>();
        const marque = (k: string, n: number) => { const d = n - (avant.get(k) ?? 0); if (d > 0) { neuf.set(k, `+${d} épisode${d > 1 ? "s" : ""}`); sortie.delete(k); return true; } return false; };
        const ordre = trier([...new Map(avantListes.flatMap(([, r]) => (r ?? []).map((i) => [i.ratingKey, i] as const))).values()]);
        const total = ordre.length, LOT = 6;
        setLimit(Math.max(120, total)); setRetirees(new Set()); setVerif({ fait: 0, total });
        for (let n = 0; n < total && vivant.current; n += LOT) {
          const lot = ordre.slice(n, n + LOT);
          const r = await api.plexEpisodes(S, lot.map((i) => i.ratingKey)).catch(() => null);
          const vus = new Map((r ?? []).map((x) => [x.ratingKey, x.episodes]));
          for (const i of lot) if (r && !(vus.has(i.ratingKey) && marque(i.ratingKey, vus.get(i.ratingKey)!))) sortie.add(i.ratingKey);
          setRetirees(new Set(sortie)); setEtiq(new Map(neuf)); setVerif({ fait: Math.min(total, n + LOT), total });
        }
        // Puis on attend que Plex ait fini (3 min au plus) et on fait le dernier contrôle.
        const fin = Date.now() + 180_000;
        while (vivant.current && Date.now() < fin) {
          const l = await api.plexSections(S).catch(() => null);
          if (!l || !l.some((s) => cibles.includes(s.key) && s.refreshing)) break;
          await pause(3000);
        }
        if (!vivant.current) return;
        const listes = await Promise.all(cibles.map(lire));
        await api.syncIncremental(S, false).catch(() => null); // séries suivies à jour, sans en ajouter
        inLib.reload();
        if (!vivant.current) return;
        let series = 0;
        for (const [, r] of listes) for (const i of r ?? []) {
          if (!avant.has(i.ratingKey)) { if (!neuf.has(i.ratingKey)) series++; neuf.set(i.ratingKey, "Nouvelle"); }
          else marque(i.ratingKey, i.episodes ?? 0);
        }
        const avecEpisodes = [...neuf.values()].filter((v) => v !== "Nouvelle").length;
        setLu((l) => { const n = { ...l }; for (const [k, r] of listes) if (r) n[k] = r; return n; });
        setRetirees(null); setVerif(null); setEtiq(null); setLimit(120);
        setNouveautes(neuf);
        if (!neuf.size) setBilan({ rien: true, texte: "Scan terminé : aucune nouvelle série ni aucun nouvel épisode à ajouter." });
        else setBilan({ rien: false, texte: `Scan terminé : ${[series ? plural(series, "nouvelle série", "nouvelles séries") : "", avecEpisodes ? `${plural(avecEpisodes, "série")} avec de nouveaux épisodes` : ""].filter(Boolean).join(", ")}. Seules ${neuf.size > 1 ? "elles restent" : "elle reste"} dans la liste.` });
      });
    } catch (e) { if (vivant.current) setBilan({ rien: false, texte: `Le scan a échoué : ${errText(e)}` }); } finally { if (vivant.current) setScanEnCours(false); }
  };
  const relire = choisies.length > 0 && choisies.every(estAmi);
  const boutonSection = (x: { cle: string; title: string }) => (
    <Button key={x.cle} variant={choisies.includes(x.cle) ? "primary" : "default"} aria-pressed={choisies.includes(x.cle)} onClick={() => basculer(x.cle)}>{choisies.includes(x.cle) && <Check className="h-3.5 w-3.5" />}{x.title}</Button>
  );
  const boutonsGroupe = (g: Groupe) => g.raison
    ? <Button key={g.id} disabled title={g.raison}><bdi>{g.nom}</bdi> : {g.raison}</Button>
    : g.sections.map(boutonSection);
  const run = async (label: string, fn: () => Promise<unknown>) => {
    try { await fn(); notify(label); } catch (e) { notify(errText(e), "err"); }
  };

  return (
    <div>
      {/* PC et téléphone en portrait : le haut (bibliothèques, filtres, sélection) reste figé au-dessus de la liste qui défile. */}
      <div className="[@media(min-height:501px)]:sticky [@media(min-height:501px)]:-top-4 [@media(min-height:501px)]:z-10 [@media(min-height:501px)]:-mx-4 [@media(min-height:501px)]:-mt-4 [@media(min-height:501px)]:mb-2 [@media(min-height:501px)]:bg-zinc-900 [@media(min-height:501px)]:px-4 [@media(min-height:501px)]:pt-4 [@media(min-height:501px)]:pb-1 [@media(min-height:501px)]:shadow-[0_10px_16px_-12px_rgba(0,0,0,.8)]">
      <div className="tel:[@media(min-height:501px)]:mb-2 tel:[@media(min-height:501px)]:flex tel:[@media(min-height:501px)]:items-center tel:[@media(min-height:501px)]:gap-2 [@media(max-height:500px)]:mb-1.5 [@media(max-height:500px)]:flex [@media(max-height:500px)]:flex-wrap [@media(max-height:500px)]:items-center [@media(max-height:500px)]:gap-1.5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 tel:[@media(min-height:501px)]:contents [@media(max-height:500px)]:contents">
        <h2 className="font-bold tel:[@media(min-height:501px)]:sr-only [@media(max-height:500px)]:sr-only">Bibliothèques</h2>
        <Button onClick={scanner} disabled={scanEnCours || (!relire && !sections.data?.length)} aria-label={relire ? `Relire la sélection (${choisies.length})` : choisies.length ? `Scanner la sélection (${choisies.length})` : "Scanner tout"} title={relire ? "Relit la liste des séries du serveur d'ami (aucun scan chez lui)" : "Demande à Plex de rechercher les nouveaux fichiers"} className="tel:[@media(min-height:501px)]:order-last tel:[@media(min-height:501px)]:w-11 tel:[@media(min-height:501px)]:shrink-0 tel:[@media(min-height:501px)]:!px-0">{relire ? <RefreshCw className="h-3.5 w-3.5" /> : <ScanLine className="h-3.5 w-3.5" />}<span className="tel:[@media(min-height:501px)]:sr-only">{relire ? <>Relire la sélection<span className="text-xs opacity-80">({choisies.length})</span></> : choisies.length ? <>Scanner la sélection<span className="text-xs opacity-80">({choisies.length})</span></> : "Scanner tout"}</span></Button>
      </div>
      {sections.loading && <Loading />}
      {sections.error && <ErrorBox error={sections.error} retry={sections.reload} />}
      {sections.data && !sections.data.length && !amis.length && <Empty>Aucune section de séries sur ce serveur.</Empty>}
      {amiSecs.error && <ErrorBox error={amiSecs.error} retry={amiSecs.reload} />}
      {amis.length > 0 && <Button onClick={() => setFeuille(true)} aria-haspopup="dialog" className="pc:!hidden shrink-0"><Server className="h-3.5 w-3.5" />Sections{choisies.length ? ` (${choisies.length})` : ""}</Button>}
      <div className={`${amis.length ? "tel:hidden " : ""}mb-3 flex flex-wrap gap-2 psp-defile tel:[@media(min-height:501px)]:-ml-1 tel:[@media(min-height:501px)]:mb-0 tel:[@media(min-height:501px)]:min-w-0 tel:[@media(min-height:501px)]:flex-1 tel:[@media(min-height:501px)]:flex-nowrap tel:[@media(min-height:501px)]:overflow-x-auto tel:[@media(min-height:501px)]:pl-1 [&>button]:shrink-0 [@media(max-height:500px)]:contents`}>
        {groupes.map((g) => (
          <Fragment key={g.id}>
            {amis.length > 0 && <span className="shrink-0 self-center text-xs font-semibold text-zinc-400"><bdi>{g.nom}</bdi></span>}
            {boutonsGroupe(g)}
          </Fragment>
        ))}
      </div>
      {feuille && (
        <Modal title="Sections à lire" onClose={() => setFeuille(false)} form>
          {groupes.map((g) => (
            <div key={g.id} className="mb-3">
              <div className="mb-1.5 text-xs font-semibold text-zinc-400"><bdi>{g.nom}</bdi></div>
              <div className="flex flex-wrap gap-2">{boutonsGroupe(g)}</div>
            </div>
          ))}
          <div className="flex justify-end"><Button variant="primary" onClick={() => setFeuille(false)}>Terminé</Button></div>
        </Modal>
      )}
      </div>
      {groupes.some((g) => g.sections.length > 0) && !choisies.length && <p className="mb-2 text-xs text-zinc-400">Choisissez une ou plusieurs bibliothèques.</p>}
      {verif && (
        <div role="status" className="mb-2 rounded-2xl bg-zinc-950/60 px-3 py-2 text-xs text-zinc-300">
          <div className="mb-1.5 flex justify-between gap-2"><span>Vérification par lots de 6 : les séries sans nouveauté sortent de la liste…</span><span className="tabular-nums">{verif.fait} / {verif.total}</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800"><div className="h-full bg-[#F27D26]" style={{ width: `${(verif.fait / Math.max(1, verif.total)) * 100}%` }} /></div>
        </div>
      )}
      {bilan && (
        <div role="status" className={cx("mb-2 flex items-start gap-2 rounded-2xl px-3 py-2 text-xs", bilan.rien ? "bg-zinc-950/60 text-zinc-300" : "bg-[#F27D26]/15 text-[#F27D26]")}>
          <span className="min-w-0 flex-1 pt-1">{bilan.texte}</span>
          {nouveautes && <Button onClick={() => setNouveautes(null)} className="shrink-0">Voir toute la liste</Button>}
          <button type="button" aria-label="Fermer le message" onClick={() => { setBilan(null); setNouveautes(null); }} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-zinc-800 tel:h-11 tel:w-11">×</button>
        </div>
      )}
      {enCours && <Loading />}
      {erreurs.map((e) => <ErrorBox key={e.k} error={`${nomSection(e.k)} : ${e.err}`} retry={() => { charger(e.k); }} />)}
      {choisies.some((k) => tronques.has(k)) && <p className="mb-2 text-xs text-zinc-400">Seules les 500 premières séries d'une section d'ami sont listées : utilisez la recherche pour affiner.</p>}
      {items && !items.length && !enCours && <Empty>{plusieurs ? "Ces bibliothèques ne contiennent aucune série." : "Cette bibliothèque ne contient aucune série."}</Empty>}
      {/* Téléphone couché : filtres et sélection sur une seule rangée, pour laisser voir la liste. */}
      <div className="[@media(max-height:500px)]:mb-2 [@media(max-height:500px)]:flex [@media(max-height:500px)]:flex-wrap [@media(max-height:500px)]:items-center [@media(max-height:500px)]:gap-1.5">
      {items && items.length > 0 && (
        <div role="search" className="mb-2 flex flex-wrap items-center gap-1.5 [@media(max-height:500px)]:contents">
          <Input type="search" aria-label="Rechercher une série par titre" placeholder="Titre…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(120); }} className="!w-40 max-[479px]:!w-full max-[479px]:flex-1 tel:[@media(min-height:501px)]:!w-auto tel:[@media(min-height:501px)]:min-w-0 tel:[@media(min-height:501px)]:flex-1" />
          <Button aria-expanded={options} aria-label={`Tri et filtres${nOptions ? ` (${nOptions} actif${nOptions > 1 ? "s" : ""})` : ""}`} onClick={() => setOptions((o) => !o)} variant={options || nOptions ? "primary" : "default"} className="pc:!hidden [@media(max-height:500px)]:!hidden shrink-0"><SlidersHorizontal className="h-3.5 w-3.5" />Options{nOptions ? ` (${nOptions})` : ""}</Button>
          <Select aria-label="Trier les séries" value={sort} onChange={(e) => setSort(e.target.value)} className={cx("tel:[@media(min-height:501px)]:basis-full", !options && "tel:[@media(min-height:501px)]:hidden")}>
            <option value="year-desc">Année récente d'abord</option>
            <option value="year-asc">Année ancienne d'abord</option>
            <option value="title-asc">Titre A-Z</option>
            <option value="title-desc">Titre Z-A</option>
          </Select>
          <Select aria-label="Filtrer par année" value={yearF} onChange={(e) => { setYearF(e.target.value); setLimit(120); }} className={cx("tel:[@media(min-height:501px)]:flex-1", !options && "tel:[@media(min-height:501px)]:hidden")}>
            <option value="">Toutes les années</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Select>
          <label className={cx("inline-flex min-h-8 items-center gap-1.5 text-xs text-zinc-300 tel:min-h-11", !options && "tel:[@media(min-height:501px)]:hidden")}><input type="checkbox" className="h-4 w-4 accent-[#F27D26]" checked={hideAdded} onChange={(e) => { setHideAdded(e.target.checked); setLimit(120); }} />Masquer les ajoutées</label>
          <span aria-live="polite" className="text-xs text-zinc-400 tel:[@media(min-height:501px)]:hidden">{plural(shown.length, "série")} sur {items.length}</span>
        </div>
      )}
      {items && items.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 [@media(max-height:500px)]:contents">
          <Button onClick={toggleAll} disabled={!addable.length || bulk?.running}>
            {allSelected ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
            {allSelected ? <>Tout <span className="tel:[@media(min-height:501px)]:sr-only">désélectionner</span></> : <>Tout <span className="tel:[@media(min-height:501px)]:sr-only">sélectionner </span>({addable.length})</>}
          </Button>
          <span className="hidden text-xs text-zinc-400 tel:[@media(min-height:501px)]:inline">{shown.length}/{items.length}</span>
          <Button variant="primary" onClick={addSelected} disabled={!selected.size || bulk?.running} className="tel:[@media(min-height:501px)]:ml-auto"><Plus className="h-3.5 w-3.5" />Ajouter<span className="tel:[@media(min-height:501px)]:sr-only"> la sélection</span> ({selected.size})</Button>
          <Info className="tel:[@media(min-height:501px)]:hidden" sujet="Ajouter la sélection">Ajoute d'un coup les séries cochées, deux à la fois. Vous pouvez suivre la progression.</Info>
          {bulk?.running && <Button onClick={() => { stopBulk.current = true; }}>Arrêter</Button>}
          {bulk && (
            <span aria-live="polite" className="text-xs text-zinc-400">
              {bulk.done}/{bulk.total}{bulk.running ? " en cours…" : " terminé"}{bulk.failed.length ? ` — échecs : ${bulk.failed.join(", ")}` : ""}
            </span>
          )}
        </div>
      )}
      </div>
      {bulk && (
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuemin={0} aria-valuemax={bulk.total} aria-valuenow={bulk.done}>
          <div className="h-full bg-[#F27D26] transition-all" style={{ width: `${(bulk.done / Math.max(bulk.total, 1)) * 100}%` }} />
        </div>
      )}
      </div>
      {items && items.length > 0 && !shown.length && <Empty>Aucune série ne correspond aux filtres.</Empty>}
      <ul className="grid gap-1.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))" }}>
        {shown.slice(0, limit).map((i) => (
          <li key={i.ratingKey} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 48px" }} className="flex h-12 items-center gap-1.5 rounded-2xl border border-transparent bg-zinc-950/60 pl-1 pr-1">
            {!has(i.ratingKey)
              ? <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center pc:w-8"><input type="checkbox" aria-label={`Sélectionner ${i.title}`} className="h-5 w-5 accent-[#F27D26] pc:h-4 pc:w-4" checked={selected.has(i.ratingKey)} disabled={bulk?.running} onChange={() => toggle(i.ratingKey)} /></label>
              : <span aria-hidden="true" className="h-11 w-11 shrink-0 pc:w-8" />}
            <span className="w-9 shrink-0 text-xs tabular-nums text-zinc-400">{i.year || "----"}</span>
            <span className="min-w-0 flex-1 truncate font-semibold" title={plusieurs ? `${i.title} · ${sectionDe.get(i.ratingKey)}` : i.title}>{i.title}</span>
            {plusieurs && <span className="max-w-[5.5rem] shrink-0 truncate rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400 max-[479px]:hidden">{sectionDe.get(i.ratingKey)}</span>}
            {i.chez && <span className="max-w-[5.5rem] shrink-0 truncate rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400" title={`chez ${i.chez}`}>chez <bdi>{i.chez}</bdi></span>}
            {(nouveautes ?? etiq)?.get(i.ratingKey) && <span className="psp-neuf shrink-0 rounded-full bg-[#F27D26] px-2 py-0.5 text-xs font-bold text-zinc-950">{(nouveautes ?? etiq)?.get(i.ratingKey)}</span>}
            {has(i.ratingKey) ? <Badge tone="green">Ajoutée</Badge> : <Button variant="primary" aria-label={`Ajouter ${i.title}`} title="Ajouter" className={cx("shrink-0 tel:h-11 tel:w-11 tel:!px-0", plusieurs && "pc:w-8 pc:!px-0 [&>span]:sr-only")} disabled={busy === i.ratingKey} onClick={() => add(i)}><Plus className="h-3.5 w-3.5" /><span className="tel:sr-only">Ajouter</span></Button>}
          </li>
        ))}
      </ul>
      {shown.length > limit && <div className="mt-2 flex justify-center"><Button onClick={() => setLimit((l) => l + 120)}>Afficher plus ({shown.length - limit})</Button></div>}
    </div>
  );
}
