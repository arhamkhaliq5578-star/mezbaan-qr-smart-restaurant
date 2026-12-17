import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { inquireAndApply } from "@/lib/payments/service";

/**
 * Safety net for lost webhooks: asks the gateway about payments still pending after 2 minutes and
 * expires abandoned ones. Call it every 5 minutes (Cloudflare Cron Trigger or any cron service)
 * with "Authorization: Bearer <CRON_SECRET>".
 */
async function handler(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const repo = getRepo();
  if (repo.kind !== "memory" && (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const stale = await repo.listStalePayments(2 * 60 * 1000, 50);
  const results: Record<string, string> = {};
  for (const p of stale) {
    try {
      results[p.ref] = (await inquireAndApply(p)).status;
    } catch (e) {
      console.error("[payments] recheck", p.ref, e);
      results[p.ref] = "error";
    }
  }
  return Response.json({ checked: stale.length, results });
}
export const GET = handler;
export const POST = handler;
