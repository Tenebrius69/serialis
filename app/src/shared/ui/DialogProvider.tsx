import { useCallback, useState, type ReactNode } from "react";
import { cx } from "../utils";
import { Ask, DialogCtx } from "../hooks/useDialog";
import { Modal } from "./Modal";
import { Button } from "./controls";

export function DialogProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<(Ask & { resolve: (v: boolean) => void }) | null>(null);
  const [toasts, setToasts] = useState<{ id: number; t: string; tone: string }[]>([]);
  const confirm = useCallback((a: Ask) => new Promise<boolean>((resolve) => setAsk({ ...a, resolve })), []);
  const notify = useCallback((t: string, tone: "ok" | "err" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x, { id, t, tone }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 5000);
  }, []);
  const close = (v: boolean) => { ask?.resolve(v); setAsk(null); };
  return (
    <DialogCtx.Provider value={{ confirm, notify }}>
      {children}
      {ask && (
        <Modal title={ask.title} onClose={() => close(false)}>
          <div className="mb-4 text-zinc-300">{ask.message}</div>
          <div className="flex justify-end gap-2">
            {!ask.infoOnly && <Button onClick={() => close(false)}>Annuler</Button>}
            <Button variant={ask.danger ? "danger" : "primary"} onClick={() => close(true)}>{ask.confirmLabel || "OK"}</Button>
          </div>
        </Modal>
      )}
      <div className="pointer-events-none fixed right-4 z-[60] flex flex-col gap-2 tel:left-4" style={{ bottom: "calc(var(--psp-bar, 0px) + 1rem)" }} aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className={cx("rounded-2xl px-4 py-3 text-[13px] shadow-xl shadow-black/60", x.tone === "err" ? "bg-red-950 text-red-300" : "bg-zinc-800 text-zinc-100")}>{x.t}</div>
        ))}
      </div>
    </DialogCtx.Provider>
  );
}
