export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
