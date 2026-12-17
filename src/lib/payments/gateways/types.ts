import type { PaymentOutcome } from "@/lib/data/repo";
import type { GatewayMode, Payment, PaymentMethod } from "../types";

export interface CheckoutRequest {
  ref: string;
  /** Rupees. */
  amount: number;
  method: PaymentMethod;
  description: string;
  /** Absolute URL the gateway sends the guest (and its result) back to. */
  returnUrl: string;
  now: Date;
}

/** What the guest's browser must do next: post a hidden form or follow a link to the gateway. */
export type CheckoutAction =
  | { kind: "post"; url: string; fields: Record<string, string> }
  | { kind: "redirect"; url: string };

/** One payment gateway. Pure HTTP/crypto logic; storage and orders stay in the service. */
export interface GatewayAdapter<C> {
  readonly id: string;
  checkout(creds: C, mode: GatewayMode, req: CheckoutRequest): Promise<CheckoutAction>;
  /** Asks the gateway directly (server to server) what happened to a payment. */
  inquire(creds: C, mode: GatewayMode, payment: Payment): Promise<PaymentOutcome>;
}

export const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
/** yyyyMMddHHmmss in Pakistan time, as JazzCash expects. */
export function pktStamp(d: Date): string {
  return new Date(d.getTime() + PKT_OFFSET_MS).toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

export const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`Gateway answered ${res.status} with non-JSON: ${text.slice(0, 120)}`);
  }
}
