import { useEffect, useState, type FormEvent } from "react";
import { ShieldCheck, LogOut } from "lucide-react";
import { api, rearmerAuth, type AuthStatus } from "../../shared/api";
import { Button, Disclosure, Info, Input, errText, useDialog } from "../../shared/ui";

const MIN = 10;

function Longueur({ n }: { n: number }) {
  const ok = n >= MIN;
  return <p className={`mt-1 text-xs ${ok ? "text-green-400" : "text-zinc-400"}`} aria-live="polite">{n} / {MIN} caractères minimum{ok ? " : longueur suffisante" : ""}</p>;
}

function Champ({ id, label, value, onChange, autoComplete }: { id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-zinc-400">{label}</label>
      <Input id={id} type="password" value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} maxLength={200} />
    </div>
  );
}

/** Carte « Sécurité » des Outils : mot de passe applicatif et sessions. */
export default function Securite() {
  const { notify, confirm } = useDialog();
  const [st, setSt] = useState<AuthStatus | null>(null);
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [conf, setConf] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const charger = () => api.authStatus().then(setSt).catch(() => setSt(null));
  useEffect(() => { charger(); }, []);

  const [open, setOpen] = useState(false);
  const [aller, setAller] = useState(false);
  // « Définir un mot de passe » : déplie la carte puis place le curseur dans le champ.
  const definir = () => { setOpen(true); setAller(true); };
  useEffect(() => { if (aller && open) { document.getElementById("mdp-nouveau")?.focus(); setAller(false); } }, [aller, open]);

  const protege = !!st?.configured;
  const valide = nouveau.length >= MIN && nouveau === conf && (!protege || actuel.length > 0);

  const soumettre = async (e: FormEvent) => {
    e.preventDefault();
    if (!valide || busy) return;
    setBusy(true); setMsg("");
    try {
      if (protege) await api.changePassword(actuel, nouveau); else await api.setup(nouveau);
      rearmerAuth();
      setActuel(""); setNouveau(""); setConf("");
      notify(protege ? "Mot de passe modifié ; les autres appareils sont déconnectés" : "Mot de passe défini : l'application est protégée");
      await charger();
    } catch (err) { setMsg(errText(err)); } finally { setBusy(false); }
  };

  const sortir = async () => {
    try { await api.logout(); } catch { /* déjà déconnecté */ }
    window.location.reload();
  };
  const sortirTous = async () => {
    if (!(await confirm({ title: "Déconnecter tous les appareils", message: "Tous les autres appareils (téléphone, autres navigateurs) devront saisir de nouveau le mot de passe. Cet appareil reste connecté.", confirmLabel: "Déconnecter", danger: true }))) return;
    try { await api.logoutAll(); notify("Les autres appareils sont déconnectés"); } catch (err) { notify(errText(err), "err"); }
  };

  return (
    <Disclosure open={open} onOpenChange={setOpen} title={<><ShieldCheck className="h-4 w-4 text-[#F27D26]" />Sécurité</>}
      hint={st ? (protege ? "Protégée par mot de passe" : <span className="font-bold text-[#F27D26]">Aucun mot de passe</span>) : undefined}
      action={st && !protege ? <Button variant="primary" onClick={definir}>Définir un mot de passe</Button> : undefined}>
      <div className="space-y-4">
        <p className="flex items-center gap-1.5 text-[13px] text-zinc-300">
          {st === null ? "État indisponible" : protege ? "Protégée par mot de passe" : <span className="text-[#F27D26]">Aucun mot de passe : toute personne qui accède à cette adresse peut utiliser Sérialis.</span>}
          <Info sujet="Mot de passe">Le mot de passe protège l'accès à Sérialis depuis le téléphone et le réseau. Choisissez une phrase d'au moins 10 caractères.</Info>
        </p>
        {st && (
          <form onSubmit={soumettre} className="max-w-sm space-y-3">
            <h2 className="font-bold text-[#F27D26]">{protege ? "Changer le mot de passe" : "Définir le mot de passe"}</h2>
            {protege && <Champ id="mdp-actuel" label="Mot de passe actuel" value={actuel} onChange={setActuel} autoComplete="current-password" />}
            <div>
              <Champ id="mdp-nouveau" label="Nouveau mot de passe" value={nouveau} onChange={setNouveau} autoComplete="new-password" />
              <Longueur n={nouveau.length} />
            </div>
            <div>
              <Champ id="mdp-confirmation" label="Confirmation" value={conf} onChange={setConf} autoComplete="new-password" />
              {conf && nouveau !== conf && <p className="mt-1 text-xs text-red-400">Les deux saisies sont différentes</p>}
            </div>
            {msg && <p role="alert" className="text-xs text-red-400">{msg}</p>}
            <Button type="submit" variant="primary" disabled={!valide || busy}>{protege ? "Changer le mot de passe" : "Définir le mot de passe"}</Button>
          </form>
        )}
        {protege && (
          <div className="flex flex-wrap gap-2 pt-0">
            <Button onClick={sortir}><LogOut className="h-4 w-4" />Se déconnecter</Button>
            <Button variant="danger" onClick={sortirTous}>Déconnecter tous les appareils</Button>
          </div>
        )}
      </div>
    </Disclosure>
  );
}
