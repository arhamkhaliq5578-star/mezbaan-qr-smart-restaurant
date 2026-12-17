import "server-only";
import { getRepo } from "@/lib/data";
import { parseJazzcashResult, verifyJazzcash } from "@/lib/payments/gateways/jazzcash";
import { applyOutcome, loadCredentials } from "@/lib/payments/service";
import type { Payment } from "@/lib/payments/types";

/**
 * Verifies a JazzCash result (return URL or IPN) with the restaurant's Integrity Salt and applies it.
 * Unknown refs or bad signatures change nothing.
 */
export async function handleJazzcashResult(fields: Record<string, string>, source: "return" | "ipn")
  : Promise<{ payment: Payment | null; ok: boolean }> {
  const repo = getRepo();
  const { ref, outcome } = parseJazzcashResult(fields);
  const payment = ref ? await repo.getPayment(ref) : null;
  const account = payment && payment.gateway === "jazzcash" ? await loadCredentials(payment.restaurantId, "jazzcash") : null;
  const ok = !!account && (await verifyJazzcash(fields, account.creds.integritySalt));
  await repo.logPaymentEvent({
    gateway: "jazzcash",
    eventKey: `${source}:${ref}:${fields.pp_ResponseCode ?? ""}:${fields.pp_SecureHash ?? Date.now()}`,
    ref, signatureOk: ok,
    payload: Object.fromEntries(Object.entries(fields).filter(([k]) => k !== "pp_Password")),
  });
  if (!payment || !ok) return { payment, ok: false };
  return { payment: await applyOutcome(payment.ref, outcome), ok: true };
}
