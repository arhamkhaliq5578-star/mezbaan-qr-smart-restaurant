import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { easypaisaConfirmUrl } from "@/lib/payments/gateways/easypaisa";
import { autoPostPage, readFields, seeOther } from "@/lib/payments/http";
import { baseUrl, callbackUrls, guestReturnUrl, inquireAndApply, loadCredentials } from "@/lib/payments/service";

/**
 * Easypay's postBackURL. First visit carries auth_token (we confirm it), the second carries the
 * result. The result isn't signed, so it is only used as a hint: the bill is settled by inquiry.
 */
async function handler(req: NextRequest) {
  const base = baseUrl(req);
  try {
    const f = await readFields(req);
    const repo = getRepo();
    if (f.auth_token) {
      // Our ref rides on the postBackURL query, so we know which restaurant's sandbox/live host to use.
      const ref = f.ref ?? f.orderRefNum ?? f.orderRefNumber ?? null;
      const payment = ref ? await repo.getPayment(ref) : null;
      const account = payment ? await loadCredentials(payment.restaurantId, "easypaisa") : null;
      const mode = account?.mode ?? "live";
      const postBackURL = `${callbackUrls(base).easypaisaReturn}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
      return autoPostPage(easypaisaConfirmUrl(mode), { auth_token: f.auth_token, postBackURL });
    }
    const ref = f.ref ?? f.orderRefNumber ?? f.orderRefNum ?? null;
    let payment = ref ? await repo.getPayment(ref) : null;
    if (payment && payment.gateway === "easypaisa") {
      await repo.logPaymentEvent({ gateway: "easypaisa", eventKey: `return:${ref}:${f.status ?? ""}:${Date.now()}`, ref, signatureOk: false, payload: f });
      payment = await inquireAndApply(payment);
    }
    return seeOther(await guestReturnUrl(base, payment));
  } catch (e) {
    console.error("[payments] easypaisa return", e);
    return seeOther(`${base}/`);
  }
}
export const GET = handler;
export const POST = handler;
