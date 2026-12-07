import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { api, ApiError } from "../../../shared/api";
import { Button, Input, cx } from "../../../shared/ui";
import AvertissementHttp from "../AvertissementHttp";

const MIN = 10;

/** Premier démarrage sur le réseau : code d'installation (journaux du serveur) puis création du mot de passe. */
export default function Installation({ codeRequis, onDone }: { codeRequis: boolean; onDone: () => void }) {
  const [code, setCode] = useState("");
  const [mdp, setMdp] = useState("");
  const [conf, setConf] = useState("");
  const [erreur, setErreur] = useState("");
  const [busy, setBusy] = useState(false);
  const valide = (!codeRequis || code.trim().length > 0) && mdp.length >= MIN && mdp === conf;

  const envoyer = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !valide) return;
    setBusy(true); setErreur("");
    try {
      await api.setup(mdp, codeRequis ? code.trim() : undefined);
      setMdp(""); setConf(""); setCode("");
      onDone();
    } catch (err) {
      const a = err as ApiError;
      setErreur(a.status === 429 && a.retryAfter ? `Trop de tentatives, réessayez dans ${Math.max(1, Math.ceil(a.retryAfter / 60))} min` : a.message || "Installation impossible");
      setBusy(false);
    }
  };

  const libelle = "mb-1 mt-3 block text-xs text-zinc-400";
  const champ = "min-h-11 text-base sm:text-sm";
  // Aide en ligne (prévention plutôt que message d'erreur) : dit ce qui manque tant que le bouton reste grisé.
  const reste = MIN - mdp.length;
  const aide = codeRequis && !code.trim() ? "Saisissez d'abord le code d'installation."
    : reste > 0 ? `Encore ${reste} caractère${reste > 1 ? "s" : ""} au moins.`
    : !conf ? "Confirmez le mot de passe." : conf !== mdp ? "Les deux mots de passe diffèrent." : "";
  return (
    <main className="flex h-full min-h-dvh items-center justify-center overflow-auto bg-zinc-950 px-4 py-8" style={{ paddingLeft: "max(1rem, env(safe-area-inset-left))", paddingRight: "max(1rem, env(safe-area-inset-right))" }}>
      <form onSubmit={envoyer} className="w-full max-w-sm rounded-3xl bg-zinc-900/70 p-6" aria-labelledby="titre-installation">
        <div className="mb-4 flex flex-col items-center gap-3">
          <img src="/logo.svg" alt="" aria-hidden="true" className="h-16 w-16" />
          <div className="text-center">
            <h1 id="titre-installation" className="text-xl font-bold tracking-wide text-[#F27D26]">Sérialis</h1>
            <p className="mt-1 text-xs uppercase tracking-widest text-zinc-400">Premier démarrage</p>
          </div>
        </div>
        <p className="text-[13px] text-zinc-300">
          Créez le mot de passe qui protégera l'application.
          {codeRequis && <> Le code d'installation figure dans les journaux du serveur (<code className="text-zinc-200">docker compose logs</code>).</>}
        </p>
        {codeRequis && (<>
          <label htmlFor="code-installation" className={libelle}>Code d'installation</label>
          <Input id="code-installation" autoFocus value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false}
            maxLength={40} placeholder="XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters" autoCorrect="off" enterKeyHint="next" className={cx(champ, "font-mono uppercase")} />
        </>)}
        <label htmlFor="mdp-installation" className={libelle}>Mot de passe (au moins {MIN} caractères)</label>
        <Input id="mdp-installation" autoFocus={!codeRequis} type="password" value={mdp} onChange={(e) => setMdp(e.target.value)}
          autoComplete="new-password" maxLength={200} enterKeyHint="next" aria-describedby="aide-installation" className={champ} />
        <label htmlFor="mdp-installation-conf" className={libelle}>Confirmation</label>
        <Input id="mdp-installation-conf" type="password" value={conf} onChange={(e) => setConf(e.target.value)}
          autoComplete="new-password" maxLength={200} enterKeyHint="done" aria-describedby="aide-installation" className={champ} aria-invalid={conf.length > 0 && conf !== mdp} />
        <p id="aide-installation" role={erreur ? "alert" : undefined} aria-live="polite" className={cx("mt-2 min-h-[1.25rem] text-xs", erreur ? "text-red-400" : "text-zinc-400")}>{erreur || aide}</p>
        <Button type="submit" variant="primary" disabled={busy || !valide} className="mt-3 min-h-11 w-full justify-center">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}Créer le mot de passe
        </Button>
        <AvertissementHttp />
      </form>
    </main>
  );
}
