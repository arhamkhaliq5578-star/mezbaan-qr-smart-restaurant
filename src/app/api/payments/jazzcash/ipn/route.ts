import type { NextRequest } from "next/server";
import { readFields } from "@/lib/payments/http";
import { handleJazzcashResult } from "../shared";

/** JazzCash IPN (set this URL in the JazzCash merchant portal). Server to server, signed. */
export async function POST(req: NextRequest) {
  try {
    const { ok } = await handleJazzcashResult(await readFields(req), "ipn");
    return Response.json(ok ? { pp_ResponseCode: "000", pp_ResponseMessage: "Received" } : { pp_ResponseCode: "101", pp_ResponseMessage: "Rejected" }, { status: ok ? 200 : 400 });
  } catch (e) {
    console.error("[payments] jazzcash ipn", e);
    return Response.json({ pp_ResponseCode: "199", pp_ResponseMessage: "Error" }, { status: 500 });
  }
}
