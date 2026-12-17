import type { NextRequest } from "next/server";
import { baseUrl, guestReturnUrl } from "@/lib/payments/service";
import { readFields, seeOther } from "@/lib/payments/http";
import { handleJazzcashResult } from "../shared";

/** JazzCash posts the guest's browser back here with the signed result. */
async function handler(req: NextRequest) {
  const base = baseUrl(req);
  try {
    const { payment } = await handleJazzcashResult(await readFields(req), "return");
    return seeOther(await guestReturnUrl(base, payment));
  } catch (e) {
    console.error("[payments] jazzcash return", e);
    return seeOther(`${base}/`);
  }
}
export const POST = handler;
export const GET = handler;
