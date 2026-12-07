import { createContext, useContext, type ReactNode } from "react";

// ---------- Modales maison (jamais alert / confirm / prompt) ----------
export interface Ask { title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; infoOnly?: boolean }
export interface Ctx { confirm: (a: Ask) => Promise<boolean>; notify: (t: string, tone?: "ok" | "err") => void }
export const DialogCtx = createContext<Ctx>({ confirm: async () => false, notify: () => {} });
export const useDialog = () => useContext(DialogCtx);
