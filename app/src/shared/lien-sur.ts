/** Lien externe sûr : seules les adresses http(s) sont gardées (jamais javascript:, data:…). */
export const lienSur = (u: string | null | undefined): string | undefined => (u && /^https?:\/\//i.test(u) ? u : undefined);
