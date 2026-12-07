// File d'attente de requêtes du navigateur : espacement minimal entre deux appels d'un même site, délai d'expiration,
// reprises bornées (429 avec Retry-After, 5xx, erreurs réseau, expiration). Une file par site (TVMaze, AniList, Fribb).
// Aucune dépendance au serveur : fetch standard injectable (essais sans réseau).

export interface OptionsFile {
  /** Espacement minimal entre le début de deux requêtes (ms). */
  ecartMs: number;
  /** Délai maximal d'une requête (ms). */
  delaiMs?: number;
  /** Reprises après la première tentative. */
  reprises?: number;
  /** Plafond d'attente d'une reprise (ms), y compris Retry-After. */
  attenteMaxMs?: number;
  fetch?: typeof fetch;
  /** Remplaçable pour les essais. */
  dormir?: (ms: number) => Promise<void>;
  maintenant?: () => number;
}

export const LIMITES_SOURCES = {
  /** TVMaze : environ 20 requêtes / 10 s par IP ; on vise 2 / s au plus. */
  tvmaze: { ecartMs: 500, delaiMs: 15000, reprises: 3, attenteMaxMs: 15000 },
  /** AniList : 90 / min documenté (30 en mode dégradé) ; on vise environ 24 / min comme le serveur PC. */
  anilist: { ecartMs: 2500, delaiMs: 15000, reprises: 2, attenteMaxMs: 60000 },
  /** Fribb : un seul gros téléchargement. */
  fribb: { ecartMs: 1000, delaiMs: 60000, reprises: 1, attenteMaxMs: 10000 },
} as const;

export class ErreurReseau extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const dormirReel = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class FileRequetes {
  private dernier = 0;
  private suite: Promise<unknown> = Promise.resolve();
  private readonly o: Required<OptionsFile>;

  constructor(o: OptionsFile) {
    this.o = {
      delaiMs: 15000, reprises: 2, attenteMaxMs: 30000,
      fetch: (u, i) => globalThis.fetch(u, i), dormir: dormirReel, maintenant: Date.now, ...o,
    };
  }

  /** Requête mise en file : une à la fois, espacée ; la réponse (ok ou non) est rendue, sauf échec réseau après reprises (exception). */
  requete(url: string, init: RequestInit = {}): Promise<Response> {
    const p = this.suite.then(() => this.executer(url, init));
    this.suite = p.catch(() => undefined);
    return p;
  }

  private async attendreSonTour() {
    const attente = this.dernier + this.o.ecartMs - this.o.maintenant();
    if (attente > 0) await this.o.dormir(attente);
    this.dernier = this.o.maintenant();
  }

  private async executer(url: string, init: RequestInit): Promise<Response> {
    let derniere: unknown;
    for (let essai = 0; essai <= this.o.reprises; essai++) {
      await this.attendreSonTour();
      const ctrl = new AbortController();
      const minuteur = setTimeout(() => ctrl.abort(), this.o.delaiMs);
      try {
        const res = await this.o.fetch(url, { ...init, redirect: "follow", credentials: "omit", signal: ctrl.signal });
        if ((res.status === 429 || res.status >= 500) && essai < this.o.reprises) {
          const ra = parseInt(res.headers.get("Retry-After") || "", 10);
          await this.o.dormir(Math.min(Number.isFinite(ra) ? ra * 1000 : 1000 * (essai + 1) * 2, this.o.attenteMaxMs));
          this.dernier = this.o.maintenant();
          continue;
        }
        return res;
      } catch (e) {
        derniere = e;
        if (essai < this.o.reprises) { await this.o.dormir(Math.min(1000 * (essai + 1), this.o.attenteMaxMs)); continue; }
      } finally {
        clearTimeout(minuteur);
      }
    }
    throw new ErreurReseau(0, `Source injoignable (${(derniere as Error)?.name === "AbortError" ? "délai dépassé" : "réseau"})`);
  }
}
