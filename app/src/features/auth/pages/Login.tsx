import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { api, ApiError } from "../../../shared/api";
import { Button, Input, cx } from "../../../shared/ui";
import AvertissementHttp from "../AvertissementHttp";

/** Écran de connexion plein écran (mot de passe applicatif). */
export default function Login({ onDone }: { onDone: () => void }) {
  const [mdp, setMdp] = useState("");
  const [voir, setVoir] = useState(false);
  const [erreur, setErreur] = useState("");
  const [busy, setBusy] = useState(false);

  const envoyer = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !mdp) return;
    setBusy(true); setErreur("");
    try {
      await api.login(mdp);
      setMdp("");
      onDone();
    } catch (err) {
      const a = err as ApiError;
      setErreur(a.status === 429 && a.retryAfter ? `Trop de tentatives, réessayez dans ${Math.max(1, Math.ceil(a.retryAfter / 60))} min` : a.message || "Connexion impossible");
      setBusy(false);
      requestAnimationFrame(() => document.getElementById("mdp-connexion")?.focus());
    }
  };

  return (
    <main className="flex h-full items-center justify-center overflow-auto bg-zinc-950 px-4 py-8" style={{ paddingLeft: "max(1rem, env(safe-area-inset-left))", paddingRight: "max(1rem, env(safe-area-inset-right))" }}>
      <form onSubmit={envoyer} className="w-full max-w-sm rounded-3xl bg-zinc-900/70 p-6" aria-labelledby="titre-connexion">
        <div className="mb-6 flex flex-col items-center gap-3">
          <img src="/logo.svg" alt="" aria-hidden="true" className="h-16 w-16" />
          <h1 id="titre-connexion" className="text-xl font-bold tracking-wide text-[#F27D26]">Sérialis</h1>
        </div>
        <label htmlFor="mdp-connexion" className="mb-1 block text-xs text-zinc-400">Mot de passe</label>
        <div className="relative">
          <Input id="mdp-connexion" autoFocus type={voir ? "text" : "password"} value={mdp} onChange={(e) => setMdp(e.target.value)}
            autoComplete="current-password" maxLength={200} required aria-invalid={!!erreur} aria-describedby={erreur ? "erreur-connexion" : undefined}
            className="pr-12 min-h-11 tel:pl-4" />
          <button type="button" onClick={() => setVoir((v) => !v)} aria-label={voir ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={voir}
            className="absolute right-0 top-0 flex h-full min-h-11 w-11 items-center justify-center rounded-full text-zinc-400 hover:text-[#F27D26] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F27D26]">
            {voir ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <p id="erreur-connexion" role="alert" className={cx("mt-2 min-h-[1.25rem] text-xs text-red-400", !erreur && "invisible")}>{erreur}</p>
        <Button type="submit" variant="primary" disabled={busy || !mdp} className="mt-3 min-h-11 w-full justify-center">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}Se connecter
        </Button>
        <AvertissementHttp />
      </form>
    </main>
  );
}
