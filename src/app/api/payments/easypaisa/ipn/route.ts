import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { readFields } from "@/lib/payments/http";
import { inquireAndApply } from "@/lib/payments/service";

const REF = /^MZ[A-Z0-9]{6,18}$/;

/** Finds our order reference in Easypay's IPN, which may only carry a URL that contains it. */
function findRef(f: Record<string, string>): string | null {
  for (const k of ["orderRefNum", "orderRefNumber", "order_id", "orderId"]) if (f[k] && REF.test(f[k])) return f[k];
  if (f.url) {
    try {
      const u = new URL(f.url);
      for (const k of ["orderRefNum", "orderRefNumber", "orderId"]) {
        const v = u.searchParams.get(k);
        if (v && REF.test(v)) return v;
      }
      const last = u.pathname.split("/").filter(Boolean).pop();
      if (last && REF.test(last)) return last;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Easypaisa IPN (set this URL in the Easypay merchant portal). We never fetch URLs it sends;
 * we take our order reference and ask the inquiry API ourselves.
 */
async function handler(req: NextRequest) {
  try {
    const f = await readFields(req);
    const ref = findRef(f);
    const repo = getRepo();
    const payment = ref ? await repo.getPayment(ref) : null;
    await repo.logPaymentEvent({ gateway: "easypaisa", eventKey: `ipn:${ref}:${Date.now()}`, ref, signatureOk: false, payload: f });
    if (payment?.gateway === "easypaisa") await inquireAndApply(payment);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("[payments] easypaisa ipn", e);
    return Response.json({ ok: false }, { status: 500 });
  }
}
export const GET = handler;
export const POST = handler;
