"use client";
import { useEffect, useRef, useState } from "react";

/** Current time, ticking every `ms`. Corrected by the server clock offset when given. */
export function useNow(ms = 1000, serverTime?: string) {
  const offset = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (serverTime) offset.current = new Date(serverTime).getTime() - Date.now();
  }, [serverTime]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset.current), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function minutesSince(iso: string | null, now: number) {
  return iso ? Math.max(0, (now - new Date(iso).getTime()) / 60_000) : 0;
}

export function formatElapsed(iso: string | null, now: number) {
  if (!iso) return "–";
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(s % 60).padStart(2, "0")}`;
}
