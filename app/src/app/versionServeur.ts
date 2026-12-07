/** Lit /version.json (écrit au build, jamais mis en cache) : la version publiée, ou null si hors ligne, redirigé (Authentik) ou réponse non JSON. */
export async function versionPubliee(): Promise<string | null> {
  if (!navigator.onLine) return null;
  try {
    const r = await fetch("/version.json", { cache: "no-store", credentials: "same-origin", redirect: "manual" });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return null;
    const v = (await r.json()) as { version?: unknown };
    return typeof v.version === "string" ? v.version : null;
  } catch { return null; }
}
