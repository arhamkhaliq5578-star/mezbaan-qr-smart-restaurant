"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { channelName, type LivePing } from "./shared";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let browserClient: SupabaseClient | null = null;
function supabase(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  browserClient ??= createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  return browserClient;
}

/** Subscribe to change pings: Supabase Realtime Broadcast, or Server-Sent Events in demo mode. */
function subscribe(restaurantId: string, onPing: (p: LivePing) => void, onStatus: (ok: boolean) => void) {
  const sb = supabase();
  if (sb) {
    const ch = sb
      .channel(channelName(restaurantId))
      .on("broadcast", { event: "changed" }, (msg) => onPing(msg.payload as LivePing))
      .subscribe((status) => onStatus(status === "SUBSCRIBED"));
    return () => void sb.removeChannel(ch);
  }
  const es = new EventSource("/api/events");
  es.onopen = () => onStatus(true);
  es.onerror = () => onStatus(false);
  es.addEventListener("changed", (e) => onPing(JSON.parse((e as MessageEvent).data)));
  return () => es.close();
}

/**
 * Fetches `url`, then re-fetches whenever a relevant change ping arrives.
 * Also re-fetches when the tab becomes visible and every 20 s as a safety net.
 */
export function useLiveData<T>(
  url: string | null,
  opts: { restaurantId?: string; tableId?: string; tableToken?: string; initial?: T; kinds?: LivePing["kind"][] } = {},
) {
  const [data, setData] = useState<T | undefined>(opts.initial);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { tableToken } = opts;
  const refresh = useCallback(async () => {
    if (!url) return;
    inflight.current?.abort();
    const ctrl = new AbortController();
    inflight.current = ctrl;
    try {
      const res = await fetch(url, {
        cache: "no-store",
        signal: ctrl.signal,
        headers: tableToken ? { "x-table-token": tableToken } : undefined,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
      setData(body as T);
      setError(null);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    }
  }, [url, tableToken]);

  useEffect(() => {
    if (!url) return;
    // Pages render with server data (opts.initial), so we only re-fetch on changes.
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    const poll = setInterval(() => void refresh(), 20_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(poll);
      inflight.current?.abort();
    };
  }, [url, refresh]);

  const { restaurantId, tableId } = opts;
  const kindsKey = opts.kinds?.join(",") ?? "";
  useEffect(() => {
    if (!url || !restaurantId) return;
    return subscribe(
      restaurantId,
      (ping) => {
        if (tableId && ping.tableId && ping.tableId !== tableId) return;
        if (kindsKey && !kindsKey.split(",").includes(ping.kind)) return;
        // Coalesce bursts (e.g. several items marked ready at once).
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void refresh(), 120);
      },
      setLive,
    );
  }, [url, restaurantId, tableId, kindsKey, refresh]);

  return { data, error, live, refresh, setData };
}
