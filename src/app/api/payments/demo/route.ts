import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { readFields, seeOther } from "@/lib/payments/http";
import { applyOutcome, baseUrl, guestReturnUrl, verifyDemoSig } from "@/lib/payments/service";

/** Demo-mode payment simulator (no Supabase). Refused on a real deployment. */
export async function POST(req: NextRequest) {
  const base = baseUrl(req);
  const f = await readFields(req);
  if (!f.ref || !f.sig || !(await verifyDemoSig(f.ref, f.sig))) return new Response("Not available", { status: 404 });
  const payment = await getRepo().getPayment(f.ref);
  if (!payment || payment.gateway !== "demo") return new Response("Not found", { status: 404 });
  await getRepo().logPaymentEvent({ gateway: "demo", eventKey: `demo:${f.ref}:${f.result}`, ref: f.ref, signatureOk: true, payload: f });
  const settled = await applyOutcome(f.ref, f.result === "approve"
    ? { status: "paid", amount: payment.amount, gatewayTxnId: `DEMO-${Date.now()}` }
    : { status: "failed", reason: "Declined in the demo simulator" });
  return seeOther(await guestReturnUrl(base, settled));
}
