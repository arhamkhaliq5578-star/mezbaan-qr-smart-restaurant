// Phase 1 staff access: a shared PIN, stored as a signed cookie.
// Phase 7 replaces this with Supabase Auth staff accounts and roles.
// No "server-only" import: proxy.ts uses verifyStaffCookie too.

export const STAFF_COOKIE = "mezbaan_staff";

function config() {
  const pin = process.env.STAFF_PIN ?? "";
  const secret = process.env.STAFF_SESSION_SECRET ?? "";
  const supabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  return { pin, secret, supabase };
}

/** Demo mode without a PIN is open. With Supabase connected, a PIN is mandatory. */
export function staffAuthMode(): "open" | "pin" | "misconfigured" {
  const { pin, secret, supabase } = config();
  if (pin && secret) return "pin";
  return supabase ? "misconfigured" : "open";
}

async function sign(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function staffCookieValue(): Promise<string> {
  const { pin, secret } = config();
  return sign(`staff:${pin}`, secret);
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyStaffCookie(value: string | undefined): Promise<boolean> {
  const mode = staffAuthMode();
  if (mode === "open") return true;
  if (mode === "misconfigured" || !value) return false;
  return safeEqual(value, await staffCookieValue());
}

export function pinMatches(pin: string): boolean {
  const { pin: expected } = config();
  return Boolean(expected) && safeEqual(pin, expected);
}
