import type { Request, Response, NextFunction } from "express";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Enveloppe un gestionnaire async : toute erreur devient une réponse JSON (Express 4 ne le fait pas). */
export const ah = (fn: (req: Request, res: Response) => Promise<unknown> | unknown) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Retire d'un texte toute URL et tout jeton (X-Plex-Token, api_key=, key=, Bearer). */
export function expurger(t: string): string {
  return t
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/X-Plex-Token[=:]?\s*\S+/gi, "[jeton]")
    .replace(/\b(api_?key|key|token)=\S+/gi, "[jeton]")
    .replace(/Bearer\s+\S+/gi, "[jeton]");
}

/** Journal d'erreur : seulement le nom et le code de l'erreur, jamais son message (qui peut citer une URL ou un jeton). */
export function logError(contexte: string, e: unknown) {
  const x = e as any;
  const nom = expurger(String(x?.name || "Error")), code = x?.code ? ` ${expurger(String(x.code))}` : "";
  console.error(`${expurger(contexte)} : ${nom}${code}`);
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const x = err as any;
  let status = 500;
  if (err instanceof HttpError) status = err.status;
  else if (Number.isInteger(x?.status) && x.status >= 400 && x.status < 500) status = x.status;
  if (status >= 500) logError("Erreur de requête", err);
  const message = err instanceof HttpError && (status < 500 || status === 502 || status === 504) ? err.message
    : status === 413 ? "Corps de requête trop volumineux"
    : status < 500 ? "Requête invalide" : "Erreur interne du serveur";
  if (!res.headersSent) res.status(status).json({ error: message });
}
