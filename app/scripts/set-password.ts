// Définit (ou remplace) le mot de passe de Sérialis dans la base indiquée par PLEX_PLANNER_DB_PATH.
// Lit le mot de passe sur l'entrée standard sans écho, ou dans SERIALIS_NEW_PASSWORD. Détruit les sessions existantes.
//   PLEX_PLANNER_DB_PATH=data/serialis.db npx tsx scripts/set-password.ts
import { db } from "../server/data/db";
import { definirMotDePasse, detruireSessions, verifierRegles } from "../server/http/auth";

function lireSansEcho(question: string): Promise<string> {
  return new Promise((ok) => {
    const entree = process.stdin;
    process.stdout.write(question);
    if (!entree.isTTY) {
      let tampon = "";
      entree.setEncoding("utf8");
      entree.on("data", (d) => (tampon += d));
      entree.on("end", () => ok(tampon.split(/\r?\n/)[0]));
      return;
    }
    let saisie = "";
    entree.setRawMode(true); entree.resume(); entree.setEncoding("utf8");
    const fin = () => { entree.setRawMode(false); entree.pause(); entree.off("data", surDonnee); process.stdout.write("\n"); };
    const surDonnee = (c: string) => {
      for (const ch of c) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") { fin(); return ok(saisie); }
        if (ch === "\u0003") { fin(); process.exit(130); }
        if (ch === "\u007f" || ch === "\b") saisie = saisie.slice(0, -1);
        else saisie += ch;
      }
    };
    entree.on("data", surDonnee);
  });
}

async function main() {
  let mdp = process.env.SERIALIS_NEW_PASSWORD;
  if (mdp === undefined) {
    mdp = await lireSansEcho("Nouveau mot de passe (10 à 200 caractères) : ");
    if (process.stdin.isTTY && (await lireSansEcho("Confirmation : ")) !== mdp) { console.error("Les deux saisies diffèrent."); process.exit(1); }
  }
  const err = verifierRegles(mdp);
  if (err) { console.error(err); process.exit(1); }
  await definirMotDePasse(mdp);
  detruireSessions();
  db.close();
  console.log("Mot de passe enregistré ; toutes les sessions ont été détruites.");
}
main().catch(() => { console.error("Échec de l'enregistrement du mot de passe."); process.exit(1); });
