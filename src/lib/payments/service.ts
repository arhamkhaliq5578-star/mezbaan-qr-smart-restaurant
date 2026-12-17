import "server-only";
import { getRepo } from "@/lib/data";
import type { PaymentOutcome } from "@/lib/data/repo";
import type { DiningTable } from "@/lib/domain/types";
import { onlineMethods, type RestaurantSettings } from "@/lib/domain/settings";
import { publish } from "@/lib/realtime/server";
import { sessionSecret } from "@/lib/server/sessions";
import { HttpError } from "@/lib/server/http";
import { newPaymentRef } from "./bill";
import { ADAPTERS, type CheckoutAction } from "./gateways";
import { toHex } from "./gateways/types";
import {
  GATEWAYS, gatewayFor, type Gateway, type GatewayCredentials, type GatewayMode, type Payment, type PaymentAccountSummary,
  type PaymentMethod,
} from "./types";
import { seal, unseal } from "./vault";

/** A pending payment nobody finished is released after this long. */
export const PAYMENT_EXPIRY_MS = 30 * 60 * 1000;

/** Public base URL for gateway return/webhook URLs. APP_BASE_URL wins over the request's own origin. */
export function baseUrl(req: Request): string {
  const configured = process.env.APP_BASE_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const u = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? u.host;
  return `${proto}://${host}`;
}

export const callbackUrls = (base: string) => ({
  jazzcashReturn: `${base}/api/payments/jazzcash/return`,
  jazzcashIpn: `${base}/api/payments/jazzcash/ipn`,
  easypaisaReturn: `${base}/api/payments/easypaisa/return`,
  easypaisaIpn: `${base}/api/payments/easypaisa/ipn`,
  recheck: `${base}/api/payments/recheck`,
});

/** Demo mode (no Supabase): a built-in simulator stands in for gateways that have no keys. */
const demoMode = () => getRepo().kind === "memory";

export async function loadCredentials<G extends Gateway>(restaurantId: string, gateway: G) {
  const acc = await getRepo().getPaymentAccount(restaurantId, gateway);
  if (!acc) return null;
  return { mode: acc.mode, creds: await unseal<GatewayCredentials[G]>(acc.credentialsEnc) };
}

/** Gateways a restaurant can take payments through right now. */
export async function connectedGateways(restaurantId: string): Promise<Gateway[]> {
  if (demoMode()) return [...GATEWAYS];
  return (await getRepo().listPaymentAccounts(restaurantId)).map((a) => a.gateway);
}

export async function availableMethods(restaurantId: string, settings: RestaurantSettings): Promise<PaymentMethod[]> {
  return onlineMethods(settings, await connectedGateways(restaurantId));
}

async function demoSig(ref: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(sessionSecret() || "demo"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`demo-pay:${ref}`))).slice(0, 32);
}
export const verifyDemoSig = async (ref: string, sig: string) => demoMode() && sig === (await demoSig(ref));

/** Guest pressed "Pay": lock the bill into a pending payment and build the gateway hand-off. */
export async function startCheckout(req: Request, table: DiningTable, settings: RestaurantSettings, method: PaymentMethod)
  : Promise<{ payment: Payment; action: CheckoutAction }> {
  const repo = getRepo();
  if (!settings.features.onlinePayments) throw new HttpError("Online payment is turned off here. Please pay at the counter.", 403);
  if (!(await availableMethods(table.restaurantId, settings)).includes(method)) {
    throw new HttpError("That payment method isn't available at this restaurant.", 403);
  }
  const gateway = gatewayFor(method, settings.cardGateway);
  const account = await loadCredentials(table.restaurantId, gateway);
  const ref = newPaymentRef();
  const base = baseUrl(req);
  const payment = await repo.startPayment({
    tableId: table.id, method, gateway: account ? gateway : "demo", mode: account ? account.mode : "demo", ref,
  });
  if (!account) {
    // Demo mode only (availableMethods already refused this in live mode).
    return { payment, action: { kind: "redirect", url: `${base}/pay/demo?ref=${ref}&sig=${await demoSig(ref)}` } };
  }
  const name = settings.displayName ?? "Mezbaan";
  const request = {
    ref, amount: payment.amount, method, now: new Date(),
    description: `${name} table ${table.number}`,
    returnUrl: gateway === "jazzcash" ? callbackUrls(base).jazzcashReturn : `${callbackUrls(base).easypaisaReturn}?ref=${ref}`,
  };
  const action = gateway === "jazzcash"
    ? await ADAPTERS.jazzcash.checkout(account.creds as GatewayCredentials["jazzcash"], account.mode, request)
    : await ADAPTERS.easypaisa.checkout(account.creds as GatewayCredentials["easypaisa"], account.mode, request);
  return { payment, action };
}

/** The single place a verified result touches orders: settle, then ping the floor and the guest. */
export async function applyOutcome(ref: string, outcome: PaymentOutcome): Promise<Payment> {
  const { payment, changed } = await getRepo().settlePayment(ref, outcome);
  if (changed) {
    await publish(payment.restaurantId, { tableId: payment.tableId, kind: "payment" });
    if (payment.status === "paid") console.info(`[payments] ${ref} paid Rs ${payment.amount} via ${payment.gateway}`);
  }
  return payment;
}

/** Ask the gateway directly. Used by callbacks that aren't signed, the re-check job and the status poll. */
export async function inquireAndApply(payment: Payment): Promise<Payment> {
  if (payment.status !== "pending") return payment;
  let outcome: PaymentOutcome = { status: "pending" };
  if (payment.gateway === "jazzcash" || payment.gateway === "easypaisa") {
    const account = await loadCredentials(payment.restaurantId, payment.gateway);
    if (account) {
      try {
        outcome = payment.gateway === "jazzcash"
          ? await ADAPTERS.jazzcash.inquire(account.creds as GatewayCredentials["jazzcash"], account.mode, payment)
          : await ADAPTERS.easypaisa.inquire(account.creds as GatewayCredentials["easypaisa"], account.mode, payment);
      } catch (e) {
        console.error(`[payments] inquiry failed for ${payment.ref}`, e);
      }
    }
  }
  if (outcome.status === "pending" && Date.now() - Date.parse(payment.createdAt) > PAYMENT_EXPIRY_MS) {
    outcome = { status: "expired", reason: "Not completed within 30 minutes" };
  }
  return outcome.status === "pending" ? payment : applyOutcome(payment.ref, outcome);
}

/** Where to send the guest's browser after the gateway. */
export async function guestReturnUrl(base: string, payment: Payment | null): Promise<string> {
  const table = payment?.tableId ? await getRepo().getTableById(payment.tableId) : null;
  if (!table || !payment) return `${base}/`;
  return `${base}/table/${table.number}?k=${encodeURIComponent(table.qrToken)}&pay=${payment.ref}`;
}

// ── Owner panel: gateway keys ────────────────────────────────────────────────

const REQUIRED: { [G in Gateway]: (keyof GatewayCredentials[G])[] } = {
  jazzcash: ["merchantId", "password", "integritySalt"],
  easypaisa: ["storeId", "hashKey", "username", "password", "accountNum"],
};

/** Saves keys; blank fields keep what was saved before. */
export async function savePaymentAccount<G extends Gateway>(
  restaurantId: string, gateway: G, mode: GatewayMode, partial: Partial<GatewayCredentials[G]>,
) {
  const existing = await loadCredentials(restaurantId, gateway);
  const merged = { ...(existing?.creds ?? {}), ...Object.fromEntries(Object.entries(partial).filter(([, v]) => v)) } as GatewayCredentials[G];
  const missing = REQUIRED[gateway].filter((k) => !merged[k]);
  if (missing.length) throw new HttpError(`Missing: ${missing.join(", ")}`, 400);
  if (gateway === "easypaisa" && new TextEncoder().encode((merged as GatewayCredentials["easypaisa"]).hashKey).length !== 16) {
    throw new HttpError("The Easypaisa Hash Key must be exactly 16 characters", 400);
  }
  await getRepo().savePaymentAccount(restaurantId, gateway, mode, await seal(merged));
}

export async function paymentAccountSummaries(restaurantId: string): Promise<PaymentAccountSummary[]> {
  const out: PaymentAccountSummary[] = [];
  for (const a of await getRepo().listPaymentAccounts(restaurantId)) {
    let idHint = "saved";
    try {
      const c = await unseal<Record<string, string>>(a.credentialsEnc);
      const id = c.merchantId ?? c.storeId ?? "";
      idHint = id.length > 4 ? `…${id.slice(-4)}` : id || "saved";
    } catch {
      idHint = "unreadable, enter again";
    }
    out.push({ gateway: a.gateway, mode: a.mode, updatedAt: a.updatedAt, idHint });
  }
  return out;
}
