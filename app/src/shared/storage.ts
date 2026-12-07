/** Stockage local robuste (valeur invalide ou indisponible -> défaut). */
export function loadLS<T>(key: string, def: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : def; } catch { return def; }
}
export function saveLS(key: string, v: unknown) {
  try { if (v === null || v === undefined) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* stockage indisponible */ }
}
