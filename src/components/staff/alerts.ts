"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const noop = () => () => {};
const savedOn = () =>
  localStorage.getItem("mezbaan-alerts") === "on" && typeof Notification !== "undefined" && Notification.permission === "granted";

/**
 * Sound + system notifications for staff screens.
 * Browsers only allow sound after a tap, so staff press "Enable alerts" once per shift.
 */
export function useStaffAlerts() {
  const ctx = useRef<AudioContext | null>(null);
  const saved = useSyncExternalStore(noop, savedOn, () => false);
  const [justEnabled, setEnabled] = useState(false);
  const enabled = saved || justEnabled;

  const enable = useCallback(async () => {
    ctx.current ??= new AudioContext();
    await ctx.current.resume();
    if (typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission();
    localStorage.setItem("mezbaan-alerts", "on");
    setEnabled(true);
  }, []);

  const alert = useCallback((title: string, body: string, urgent = false) => {
    try {
      const ac = (ctx.current ??= new AudioContext());
      const tones = urgent ? [880, 660, 880] : [660, 880];
      tones.forEach((f, i) => {
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.frequency.value = f;
        o.connect(g).connect(ac.destination);
        const t = ac.currentTime + i * 0.18;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        o.start(t);
        o.stop(t + 0.17);
      });
    } catch {}
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
        new Notification(title, { body, tag: title });
      }
    } catch {}
    if ("vibrate" in navigator) navigator.vibrate?.(urgent ? [200, 100, 200] : 150);
  }, []);

  return { enabled, enable, alert };
}

/** Calls `onNew` with ids that weren't in the previous list (skips the first render). */
export function useNewIds(ids: string[], onNew: (fresh: string[]) => void) {
  const seen = useRef<Set<string> | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    const current = new Set(key ? key.split(",") : []);
    if (seen.current) {
      const fresh = [...current].filter((id) => !seen.current!.has(id));
      if (fresh.length) onNew(fresh);
    }
    seen.current = current;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the id list on purpose
  }, [key]);
}
