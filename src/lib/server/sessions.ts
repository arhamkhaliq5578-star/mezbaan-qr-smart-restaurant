// Signed cookie sessions for the owner panel and the super admin (Web Crypto, so proxy.ts can use it).
// Phase 7 can swap these for Supabase Auth accounts without touching the pages.

export const OWNER_COOKIE = "mezbaan_owner";
export const SUPER_COOKIE = "mezbaan_super";
const DAY = 86_400;

const supabaseOn = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

/** Demo mode gets a fixed secret; with Supabase connected a real secret is required. */
export function sessionSecret(): string {
  const s = process.env.SESSION_SECRET || process.env.STAFF_SESSION_SECRET || "";
  if (s) return s;
  return supabaseOn() ? "" : "mezbaan-demo-only-secret";
}

async function hmac(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signSession(subject: string, ttlSeconds = DAY): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const body = `${subject}.${Math.floor(Date.now() / 1000) + ttlSeconds}`;
  return `${body}.${await hmac(body, secret)}`;
}

/** Returns the subject (restaurant id, or "super") if the cookie is valid and unexpired. */
export async function readSession(value: string | undefined): Promise<string | null> {
  const secret = sessionSecret();
  if (!value || !secret) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [subject, exp, sig] = parts;
  if (Number(exp) < Date.now() / 1000) return null;
  const expected = await hmac(`${subject}.${exp}`, secret);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0 ? subject : null;
}

/** Super admin: SUPER_ADMIN_PASSWORD. Demo mode without one is open; with Supabase it's required. */
export function superAdminMode(): "open" | "password" | "misconfigured" {
  if (process.env.SUPER_ADMIN_PASSWORD && sessionSecret()) return "password";
  return supabaseOn() ? "misconfigured" : "open";
}

export async function isSuperAdmin(cookie: string | undefined): Promise<boolean> {
  const mode = superAdminMode();
  if (mode === "open") return true;
  if (mode === "misconfigured") return false;
  return (await readSession(cookie)) === "super";
}

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge,
});
