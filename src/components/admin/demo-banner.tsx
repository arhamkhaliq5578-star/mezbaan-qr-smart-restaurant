import { getRepo } from "@/lib/data";

/** Loud warning when the server runs without Supabase: data lives in memory only. */
export function DemoBanner() {
  if (getRepo().kind !== "memory") return null;
  return (
    <div role="alert" className="mx-auto mt-3 max-w-6xl rounded-2xl border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
      <b>Demo mode: not connected to Supabase.</b> Restaurants, PINs and orders are kept in this server&apos;s
      memory only, so they can disappear or not be found on the next request (always on Cloudflare).
      Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> on the server and redeploy.
    </div>
  );
}
