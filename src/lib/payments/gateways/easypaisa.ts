// Easypaisa "Easypay" hosted checkout (wallet MA_PAYMENT_METHOD, card CC_PAYMENT_METHOD).
// Step 1: browser goes to Index.jsf with an AES-encrypted merchantHashedReq.
// Step 2: Easypay returns to postBackURL with auth_token; we post it to Confirm.jsf.
// Step 3: Easypay returns to postBackURL with status. That redirect is NOT signed, so every
// result is confirmed with the inquire-transaction API before a bill is marked paid.
import type { PaymentOutcome } from "@/lib/data/repo";
import type { EasypaisaCredentials, GatewayMode } from "../types";
import { postJson, type GatewayAdapter } from "./types";

const BASE: Record<GatewayMode, string> = {
  sandbox: "https://easypaystg.easypaisa.com.pk",
  live: "https://easypay.easypaisa.com.pk",
};
export const easypaisaIndexUrl = (mode: GatewayMode) => `${BASE[mode]}/easypay/Index.jsf`;
export const easypaisaConfirmUrl = (mode: GatewayMode) => `${BASE[mode]}/easypay/Confirm.jsf`;
const inquiryUrl = (mode: GatewayMode) => `${BASE[mode]}/easypay-service/rest/v4/inquire-transaction`;

/** AES-128-ECB with PKCS#5 padding, built from Web Crypto AES-CBC one block at a time (works on Workers). */
export async function aesEcbBase64(plain: string, hashKey: string): Promise<string> {
  const keyBytes = new TextEncoder().encode(hashKey);
  if (keyBytes.length !== 16) throw new Error("Easypaisa Hash Key must be 16 characters");
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-CBC", false, ["encrypt"]);
  const data = new TextEncoder().encode(plain);
  const pad = 16 - (data.length % 16);
  const padded = new Uint8Array(data.length + pad);
  padded.set(data);
  padded.fill(pad, data.length);
  const out = new Uint8Array(padded.length);
  const zero = new Uint8Array(16);
  for (let i = 0; i < padded.length; i += 16) {
    const block = await crypto.subtle.encrypt({ name: "AES-CBC", iv: zero }, key, padded.slice(i, i + 16));
    out.set(new Uint8Array(block).slice(0, 16), i);
  }
  return Buffer.from(out).toString("base64");
}

/** The signed request string: fields sorted by name, key=value joined with &. */
export function easypaisaHashString(fields: Record<string, string>): string {
  return Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("&");
}

export function easypaisaInquiryOutcome(r: Record<string, unknown>): PaymentOutcome {
  if (r.responseCode !== "0000") return { status: "pending" };
  const st = String(r.transactionStatus ?? "").toUpperCase();
  const amount = r.transactionAmount != null ? Number(r.transactionAmount) : null;
  if (st === "PAID") return { status: "paid", amount, gatewayTxnId: (r.transactionId as string) ?? null };
  if (["FAILED", "REVERSED", "DROPPED", "EXPIRED", "BLOCKED"].includes(st)) {
    return { status: "failed", reason: `Easypaisa: ${st}`, gatewayTxnId: (r.transactionId as string) ?? null };
  }
  return { status: "pending" };
}

export const easypaisa: GatewayAdapter<EasypaisaCredentials> = {
  id: "easypaisa",

  async checkout(creds, mode, req) {
    const signed: Record<string, string> = {
      amount: req.amount.toFixed(1),
      autoRedirect: "1",
      orderRefNum: req.ref,
      paymentMethod: req.method === "card" ? "CC_PAYMENT_METHOD" : "MA_PAYMENT_METHOD",
      postBackURL: req.returnUrl,
      storeId: creds.storeId,
    };
    const merchantHashedReq = await aesEcbBase64(easypaisaHashString(signed), creds.hashKey);
    const qs = new URLSearchParams({ ...signed, merchantHashedReq });
    return { kind: "redirect", url: `${easypaisaIndexUrl(mode)}?${qs}` };
  },

  async inquire(creds, mode, payment) {
    const r = await postJson(
      inquiryUrl(mode),
      { orderId: payment.ref, storeId: creds.storeId, accountNum: creds.accountNum },
      { Credentials: Buffer.from(`${creds.username}:${creds.password}`).toString("base64") },
    );
    return easypaisaInquiryOutcome(r);
  },
};
