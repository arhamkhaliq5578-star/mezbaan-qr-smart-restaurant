// Encrypts each restaurant's gateway credentials before they are stored (AES-256-GCM, Web Crypto).
// The key comes from PAYMENTS_ENCRYPTION_KEY; demo mode (no Supabase) uses a fixed demo key.

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

function secret(): string {
  const k = process.env.PAYMENTS_ENCRYPTION_KEY ?? "";
  if (k.length >= 16) return k;
  const supabaseOn = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (supabaseOn) throw new VaultError("Set PAYMENTS_ENCRYPTION_KEY (at least 16 characters) on the server first");
  return "mezbaan-demo-payments-key";
}

export class VaultError extends Error {}

async function key(): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(secret()));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), enc.encode(JSON.stringify(value)));
  return `v1.${b64(iv)}.${b64(new Uint8Array(ct))}`;
}

export async function unseal<T>(sealed: string): Promise<T> {
  const [v, iv, ct] = sealed.split(".");
  if (v !== "v1" || !iv || !ct) throw new VaultError("Unreadable credentials");
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(), unb64(ct));
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    throw new VaultError("Saved gateway keys can't be read. Was PAYMENTS_ENCRYPTION_KEY changed? Enter the keys again.");
  }
}
