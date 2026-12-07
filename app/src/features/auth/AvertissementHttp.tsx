import { ShieldAlert } from "lucide-react";

const HOTES_LOCAUX = ["localhost", "127.0.0.1", "[::1]"];

/** Page servie en HTTP clair hors de la machine elle-même : le mot de passe et le cookie passent en clair sur le réseau. */
export const connexionNonChiffree = () => {
  try { return window.location.protocol === "http:" && !HOTES_LOCAUX.includes(window.location.hostname.toLowerCase()); } catch { return false; }
};

/** Petit bandeau des écrans de connexion et d'installation, affiché seulement en HTTP hors localhost. */
export default function AvertissementHttp() {
  if (!connexionNonChiffree()) return null;
  return (
    <p role="note" className="mt-4 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-[12px] leading-snug text-amber-200">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Connexion non chiffrée (HTTP) : le mot de passe circule en clair sur le réseau. À réserver au réseau local de confiance ; depuis Internet, passez par un proxy HTTPS.</span>
    </p>
  );
}
