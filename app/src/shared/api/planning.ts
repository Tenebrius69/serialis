import { get, post } from "./client";
import type { AgendaItem } from "./types";

export const apiPlanning = {
  agenda: () => get<AgendaItem[]>("/api/agenda"),
  syncAgenda: (onlyUnlinked = false) => post<{ syncedCount: number; failedCount: number }>(`/api/agenda/sync${onlyUnlinked ? "?onlyUnlinked=true" : ""}`),
};
