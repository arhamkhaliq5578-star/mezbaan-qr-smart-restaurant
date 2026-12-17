// JazzCash Hosted Checkout (page redirection), v1.1.
// The guest's browser posts a signed form to JazzCash; JazzCash posts the signed result back to
// pp_ReturnURL (and to the IPN URL set in the JazzCash merchant portal). Paid only after the
// pp_SecureHash checks out with the restaurant's Integrity Salt.
import type { PaymentOutcome } from "@/lib/data/repo";
import type { GatewayMode, JazzCashCredentials } from "../types";
import { pktStamp, postJson, safeEqual, toHex, type GatewayAdapter } from "./types";

const BASE: Record<GatewayMode, string> = {
  sandbox: "https://sandbox.jazzcash.com.pk",
  live: "https://payments.jazzcash.com.pk",
};
export const jazzcashCheckoutUrl = (mode: GatewayMode) => `${BASE[mode]}/CustomerPortal/transactionmanagement/merchantform/`;
const inquiryUrl = (mode: GatewayMode) => `${BASE[mode]}/ApplicationAPI/API/PaymentInquiry/Inquire`;

/**
 * pp_SecureHash = HMAC-SHA256(salt, salt & v1 & v2 …), values of every non-empty pp_* field
 * sorted by field name (pp_SecureHash itself excluded), upper-case hex.
 */
export async function jazzcashHash(fields: Record<string, string>, salt: string): Promise<string> {
  const values = Object.keys(fields)
    .filter((k) => k.toLowerCase().startsWith("pp") && k !== "pp_SecureHash")
    .sort()
    .map((k) => fields[k])
    .filter((v) => v !== undefined && v !== null && v !== "");
  const message = [salt, ...values].join("&");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message))).toUpperCase();
}

export async function verifyJazzcash(fields: Record<string, string>, salt: string): Promise<boolean> {
  const given = (fields.pp_SecureHash ?? "").toUpperCase();
  return given.length > 0 && safeEqual(given, await jazzcashHash(fields, salt));
}

/** JazzCash response codes → our status. 000/121 = success, 124/157 = still pending. */
export function jazzcashOutcome(code: string | undefined, message?: string): PaymentOutcome["status"] {
  if (code === "000" || code === "121") return "paid";
  if (code === "124" || code === "157" || !code) return "pending";
  void message;
  return "failed";
}

/** Reads a JazzCash result (return URL or IPN) into an outcome. Signature must be checked first. */
export function parseJazzcashResult(fields: Record<string, string>): { ref: string | null; outcome: PaymentOutcome } {
  const status = jazzcashOutcome(fields.pp_ResponseCode, fields.pp_ResponseMessage);
  const paisa = Number(fields.pp_Amount);
  return {
    ref: fields.pp_TxnRefNo || null,
    outcome: {
      status,
      gatewayTxnId: fields.pp_RetreivalReferenceNo || fields.pp_RetrievalReferenceNo || fields.pp_TxnRefNo || null,
      amount: Number.isFinite(paisa) && paisa > 0 ? paisa / 100 : null,
      reason: status === "failed" ? `${fields.pp_ResponseCode}: ${fields.pp_ResponseMessage ?? "Declined"}` : null,
    },
  };
}

export const jazzcash: GatewayAdapter<JazzCashCredentials> = {
  id: "jazzcash",

  async checkout(creds, mode, req) {
    const expiry = new Date(req.now.getTime() + 60 * 60 * 1000);
    const fields: Record<string, string> = {
      pp_Version: "1.1",
      pp_TxnType: req.method === "card" ? "MPAY" : "MWALLET",
      pp_Language: "EN",
      pp_MerchantID: creds.merchantId,
      pp_SubMerchantID: "",
      pp_Password: creds.password,
      pp_BankID: "",
      pp_ProductID: "",
      pp_TxnRefNo: req.ref,
      pp_Amount: String(Math.round(req.amount * 100)),
      pp_TxnCurrency: "PKR",
      pp_TxnDateTime: pktStamp(req.now),
      pp_BillReference: req.ref,
      pp_Description: req.description.replace(/[^A-Za-z0-9 .,-]/g, "").slice(0, 100) || "Mezbaan bill",
      pp_TxnExpiryDateTime: pktStamp(expiry),
      pp_ReturnURL: req.returnUrl,
      ppmpf_1: "", ppmpf_2: "", ppmpf_3: "", ppmpf_4: "", ppmpf_5: "",
    };
    fields.pp_SecureHash = await jazzcashHash(fields, creds.integritySalt);
    return { kind: "post", url: jazzcashCheckoutUrl(mode), fields };
  },

  async inquire(creds, mode, payment) {
    const body: Record<string, string> = {
      pp_TxnRefNo: payment.ref, pp_MerchantID: creds.merchantId, pp_Password: creds.password,
    };
    body.pp_SecureHash = await jazzcashHash(body, creds.integritySalt);
    const r = (await postJson(inquiryUrl(mode), body)) as Record<string, string>;
    if (r.pp_ResponseCode !== "000") return { status: "pending" };
    const status = jazzcashOutcome(r.pp_PaymentResponseCode ?? r.pp_ResponseCode);
    return {
      status,
      gatewayTxnId: r.pp_RetreivalReferenceNo ?? null,
      amount: r.pp_Amount ? Number(r.pp_Amount) / 100 : null,
      reason: status === "failed" ? `${r.pp_PaymentResponseCode}: ${r.pp_PaymentResponseMessage ?? "Declined"}` : null,
    };
  },
};
