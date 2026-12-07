// Connexion à Plex (version autonome) : code PIN, ouverture de la page Plex dans un nouvel onglet, attente, erreurs lisibles.
// Le mot de passe se tape chez Plex ; ce composant ne voit que le résultat. Le jeton du serveur est chiffré par le moteur.
import { useEffect, useRef, useState } from "react";
import { ExternalLink, LogIn, Server } from "lucide-react";
import { api } from "../../shared/api";
import { Button, ErrorBox, Loading, errText } from "../../shared/ui";

const ATTENTE_MAX_MS = 15 * 60_000;

/** Les erreurs de connexion les plus fréquentes, dites en clair avec la marche à suivre. */
function Aide({ message }: { message: string }) {
  const https = /https|sécuris/i.test(message), maison = /Wi-?Fi|injoignable/i.test(message);
  return (
    <div className="space-y-2">
      <ErrorBox error={message} />
      {https && (
        <div className="rounded-2xl bg-zinc-950/60 p-3 text-xs text-zinc-300">
          <p className="mb-1 font-bold text-zinc-100">Activer les connexions sécurisées dans Plex</p>
          <ol className="list-decimal space-y-1 pl-4 text-zinc-400">
            <li>Ouvrez Plex Web sur votre ordinateur, puis Paramètres › Serveur › Réseau.</li>
            <li>Réglez « Connexions sécurisées » sur « Préférées » (ou « Obligatoires »), puis enregistrez.</li>
            <li>Revenez ici et touchez « Réessayer ». Le téléphone doit être sur le Wi-Fi de la maison.</li>
          </ol>
        </div>
      )}
      {maison && !https && <p className="text-xs text-zinc-400">Connectez le téléphone au Wi-Fi de la maison (même réseau que votre serveur Plex), puis réessayez.</p>}
    </div>
  );
}

export default function ConnexionPlex({ onConnecte }: { onConnecte: () => void }) {
  const [etat, setEtat] = useState<"repos" | "attente" | "serveur">("repos");
  const [lien, setLien] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [choix, setChoix] = useState<{ id: string; name: string }[] | null>(null);
  const jeton = useRef<string | null>(null); // gardé en mémoire le temps de la connexion seulement
  const onglet = useRef<Window | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const test = useRef<(() => void) | null>(null);

  const arreter = () => { if (timer.current) clearInterval(timer.current); timer.current = null; test.current = null; };
  useEffect(() => {
    const v = () => { if (document.visibilityState === "visible") test.current?.(); };
    document.addEventListener("visibilitychange", v);
    return () => { document.removeEventListener("visibilitychange", v); arreter(); };
  }, []);

  const relier = async (token: string, id?: string) => {
    setEtat("serveur"); setErr(null); setChoix(null);
    try {
      const r = await api.plexConnect(token, id);
      if (r.choices) { setChoix(r.choices); setEtat("repos"); return; }
      jeton.current = null; setEtat("repos"); onConnecte();
    } catch (e) { setErr(errText(e)); setEtat("repos"); }
  };

  const demarrer = async () => {
    setErr(null); setLien(null); setChoix(null);
    // Ouvert dans le geste de l'utilisateur (sinon bloqué), puis détaché de Sérialis avant d'aller chez Plex.
    const w = window.open("about:blank", "_blank");
    if (w) { try { w.opener = null; } catch { /* déjà détaché */ } }
    onglet.current = w; setEtat("attente");
    try {
      const p = await api.plexPin(true);
      if (!p.authUrl?.startsWith("https://app.plex.tv/auth#")) throw new Error("Réponse inattendue de plex.tv");
      if (w && !w.closed) w.location.replace(p.authUrl);
      setLien(p.authUrl);
      arreter();
      const fin = Date.now() + ATTENTE_MAX_MS;
      let enCours = false;
      const f = async () => {
        if (Date.now() > fin) { arreter(); setEtat("repos"); setLien(null); setErr("Connexion non terminée : recommencez."); return; }
        if (enCours) return;
        enCours = true;
        try {
          const r = await api.plexPinCheck(p.id);
          if (r.authToken && test.current === f) { arreter(); try { onglet.current?.close(); } catch { /* onglet d'une autre origine */ } setLien(null); jeton.current = r.authToken; await relier(r.authToken); }
        } catch { /* nouvel essai au prochain tour */ } finally { enCours = false; }
      };
      test.current = f; timer.current = setInterval(f, 2000);
    } catch (e) { try { w?.close(); } catch { /* rien */ } setEtat("repos"); setErr(errText(e)); }
  };
  const annuler = () => { arreter(); try { onglet.current?.close(); } catch { /* rien */ } setEtat("repos"); setLien(null); };

  return (
    <div className="space-y-3">
      {etat === "repos" && !choix && <Button variant="primary" className="min-h-12 w-full justify-center landscape:w-auto" onClick={demarrer}><LogIn className="h-4 w-4" />{err ? "Réessayer" : "Se connecter à Plex"}</Button>}
      {etat === "attente" && (
        <div className="space-y-2 rounded-2xl bg-zinc-950/60 p-3">
          <Loading label="Terminez la connexion dans l'onglet Plex, puis revenez ici…" />
          <p className="text-xs text-zinc-400">Sérialis ne voit jamais votre mot de passe. Le retour est automatique.</p>
          <div className="flex flex-wrap gap-2">
            {lien && <a href={lien} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#F27D26]/15 px-4 text-xs font-semibold text-[#F27D26] hover:bg-[#F27D26]/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]"><ExternalLink className="h-3.5 w-3.5" />Ouvrir la page Plex</a>}
            <Button onClick={annuler}>Annuler</Button>
          </div>
        </div>
      )}
      {etat === "serveur" && <Loading label="Recherche de votre serveur Plex…" />}
      {choix && jeton.current && (
        <div className="rounded-2xl bg-zinc-950/60 p-3">
          <h3 className="mb-2 text-sm font-bold">Quel serveur suivre ?</h3>
          <div className="flex flex-wrap gap-2">{choix.map((c) => <Button key={c.id} variant="primary" onClick={() => relier(jeton.current!, c.id)}><Server className="h-3.5 w-3.5" />{c.name}</Button>)}</div>
        </div>
      )}
      {err && <Aide message={err} />}
    </div>
  );
}
