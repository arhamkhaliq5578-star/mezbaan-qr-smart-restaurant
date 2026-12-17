import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { handle, json, readJson, requireOwner } from "@/lib/server/http";
import { baseUrl, callbackUrls, paymentAccountSummaries, savePaymentAccount } from "@/lib/payments/service";
import { GATEWAYS, type Gateway } from "@/lib/payments/types";
import { paymentAccountSchema } from "@/lib/validation";

/** Connected gateways (no secrets), recent payments and the URLs to paste into the gateway portals. */
export const GET = handle(async (req: NextRequest) => {
  const rid = await requireOwner(req);
  const repo = getRepo();
  return json({
    accounts: await paymentAccountSummaries(rid),
    payments: (await repo.listPayments(rid, 30)).map((p) => ({
      ref: p.ref, status: p.status, amount: p.amount, method: p.method, gateway: p.gateway, mode: p.mode,
      createdAt: p.createdAt, paidAt: p.paidAt, failureReason: p.failureReason, gatewayTxnId: p.gatewayTxnId,
    })),
    urls: callbackUrls(baseUrl(req)),
    demo: repo.kind === "memory",
  });
});

/** Save (or update) one gateway's keys. Blank secret fields keep the saved value. */
export const PUT = handle(async (req: NextRequest) => {
  const rid = await requireOwner(req);
  const body = await readJson(req, paymentAccountSchema);
  await savePaymentAccount(rid, body.gateway, body.mode, body.credentials);
  return json({ accounts: await paymentAccountSummaries(rid) });
});

export const DELETE = handle(async (req: NextRequest) => {
  const rid = await requireOwner(req);
  const g = req.nextUrl.searchParams.get("gateway") as Gateway;
  if (!GATEWAYS.includes(g)) return json({ error: "Unknown gateway" }, 400);
  await getRepo().savePaymentAccount(rid, g, "sandbox", null);
  return json({ accounts: await paymentAccountSummaries(rid) });
});
