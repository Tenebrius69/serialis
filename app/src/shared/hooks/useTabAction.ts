import { ACTION_EVENT, type TabAction } from "../events";
import { useEffect, useRef } from "react";

export function useTabAction(h: (a: TabAction) => void) {
  const ref = useRef(h); ref.current = h;
  useEffect(() => { const f = (e: Event) => ref.current((e as CustomEvent<TabAction>).detail); window.addEventListener(ACTION_EVENT, f); return () => window.removeEventListener(ACTION_EVENT, f); }, []);
}
