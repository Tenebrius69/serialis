import { get, post, qs } from "./client";
import type { AuditShow, AuditLast, Identification, IdentDetail, TypesResult, RelinkResult, Srv } from "./types";

export const apiAudit = {
  audit: (o: { source?: number; section_ids?: string; force?: boolean } = {}) =>
    get<AuditShow[]>(`/api/library/audit?${qs({ ...o, force: o.force ? true : undefined })}`),
  auditLast: () => get<AuditLast>("/api/library/audit/last"),
  auditOne: (id: number) => get<AuditShow | null>(`/api/library/${id}/audit-data`),
  identification: () => get<Identification>("/api/library/identification"),
  identDetail: (id: number) => get<IdentDetail>(`/api/library/${id}/identification`),
  confirmLink: (id: number, confirmed: boolean) => post<{ success: true }>(`/api/library/${id}/identification/confirm`, { confirmed }),
  checkTypes: () => post<TypesResult>("/api/library/identification/types", {}),
  relink: (ids?: number[]) => post<RelinkResult>("/api/library/identification/relink", ids ? { ids } : {}),
  auditShow: (id: number, srv?: Partial<Srv>) => get<AuditShow>(`/api/library/audit/${id}?${qs({ ...srv })}`),
};
