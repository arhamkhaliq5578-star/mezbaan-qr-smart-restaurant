import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env, supabaseEnabled } from "@/lib/server/env";
import { channelName, type LivePing } from "./shared";

type Listener = (ping: LivePing) => void;
const g = globalThis as unknown as { __mezbaanListeners?: Set<Listener>; __mezbaanBroadcaster?: SupabaseClient };
const listeners = (g.__mezbaanListeners ??= new Set());

/** Demo mode: /api/events streams these to browsers over Server-Sent Events. */
export function subscribeLocal(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Tell every open screen that something changed. The ping carries no private data,
 * only which table changed; each screen re-fetches what it is allowed to see.
 * Supabase mode: Realtime Broadcast (works across serverless instances).
 */
export async function publish(restaurantId: string, ping: Omit<LivePing, "at">): Promise<void> {
  const full: LivePing = { ...ping, at: Date.now() };
  for (const fn of listeners) fn(full);
  if (!supabaseEnabled()) return;
  g.__mezbaanBroadcaster ??= createClient(env.supabaseUrl, env.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const client = g.__mezbaanBroadcaster;
  const channel = client.channel(channelName(restaurantId));
  try {
    const res = await channel.httpSend("changed", full);
    if (!res.success) console.error("[realtime] broadcast failed", res.status, res.error);
  } catch (err) {
    console.error("[realtime] broadcast failed", err);
  } finally {
    await client.removeChannel(channel);
  }
}
