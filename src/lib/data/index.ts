import "server-only";
import { env, supabaseEnabled } from "@/lib/server/env";
import { MemoryRepo } from "./memory-repo";
import type { Repo } from "./repo";
import { SupabaseRepo } from "./supabase-repo";

const g = globalThis as unknown as { __mezbaanRepo?: Repo };

/** One repo per server process (kept on globalThis so dev hot-reload doesn't wipe demo data). */
export function getRepo(): Repo {
  g.__mezbaanRepo ??= supabaseEnabled()
    ? new SupabaseRepo(env.supabaseUrl, env.supabaseServiceKey, env.restaurantSlug)
    : new MemoryRepo();
  return g.__mezbaanRepo;
}

export { DomainError } from "./repo";
