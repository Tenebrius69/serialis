// Statuts d'une série (fonctions pures, sans dépendance).

export type SeriesStatus = "continuing" | "ended" | "upcoming" | "canceled" | "unknown";

export function normalizeStatus(s: unknown): SeriesStatus {
  const v = String(s ?? "").trim().toLowerCase();
  if (v === "continuing" || v === "running") return "continuing";
  if (v === "ended") return "ended";
  if (v === "to be determined" || v === "in development" || v === "upcoming") return "upcoming";
  if (v === "canceled" || v === "cancelled") return "canceled";
  return "unknown";
}

/** Libellé historique attendu par l'interface. */
export function legacyStatus(s: string | null | undefined): string | null {
  switch (s) {
    case "continuing": return "Continuing";
    case "ended": return "Ended";
    case "upcoming": return "To Be Determined";
    case "canceled": return "Canceled";
    case "unknown": return "Unknown";
    default: return null;
  }
}
