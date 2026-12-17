import { createCipheriv, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MemoryRepo } from "@/lib/data/memory-repo";
import { menuItems, restaurant, tables } from "@/lib/data/seed";
import { DEFAULT_SETTINGS, onlineMethods } from "@/lib/domain/settings";
import { computeBill, newPaymentRef } from "@/lib/payments/bill";
import {
  aesEcbBase64, easypaisa, easypaisaHashString, easypaisaInquiryOutcome,
} from "@/lib/payments/gateways/easypaisa";
import { jazzcash, jazzcashHash, parseJazzcashResult, verifyJazzcash } from "@/lib/payments/gateways/jazzcash";
import { gatewayFor } from "@/lib/payments/types";
import { seal, unseal } from "@/lib/payments/vault";
import { freshDb } from "./helpers/db";

const T1 = tables[0];
const RID = restaurant.id;
const dish = menuItems.find((m) => !m.isCombo)!;

/** Places and approves one order; returns its id and total. */
async function approvedOrder(repo: MemoryRepo, qty = 2) {
  await repo.openSession(T1.id);
  const { orderId } = await repo.placeOrder(T1.id, [{ menuItemId: dish.id, quantity: qty }]);
  await repo.approveOrder(orderId, 20);
  const o = (await repo.getGuestView(T1.id)).orders.find((x) => x.id === orderId)!;
  return { orderId, total: o.total };
}

describe("payment settings", () => {
  it("routes methods to gateways and only offers connected ones", () => {
    expect(gatewayFor("jazzcash_wallet", "easypaisa")).toBe("jazzcash");
    expect(gatewayFor("card", "easypaisa")).toBe("easypaisa");
    const s = { ...DEFAULT_SETTINGS, features: { ...DEFAULT_SETTINGS.features, onlinePayments: true } };
    expect(onlineMethods(s, ["jazzcash"])).toEqual(["jazzcash_wallet", "card"]);
    expect(onlineMethods(s, [])).toEqual([]);
    expect(onlineMethods({ ...s, features: { ...s.features, onlinePayments: false } }, ["jazzcash", "easypaisa"])).toEqual([]);
  });

  it("makes references both gateways accept", () => {
    const ref = newPaymentRef();
    expect(ref).toMatch(/^MZ[A-Z0-9]+$/);
    expect(ref.length).toBeLessThanOrEqual(20);
    expect(newPaymentRef()).not.toBe(ref);
  });
});

describe("credential vault", () => {
  it("round-trips and refuses tampered data", async () => {
    const sealed = await seal({ merchantId: "MC123", password: "p", integritySalt: "s" });
    expect(sealed).not.toContain("MC123");
    expect(await unseal(sealed)).toEqual({ merchantId: "MC123", password: "p", integritySalt: "s" });
    const [v, iv, ct] = sealed.split(".");
    const flipped = `${v}.${iv}.${ct.slice(0, -4)}${ct.slice(-4) === "AAAA" ? "BBBB" : "AAAA"}`;
    await expect(unseal(flipped)).rejects.toThrow(/can't be read/);
  });
});

describe("JazzCash", () => {
  const creds = { merchantId: "MC1234", password: "pass", integritySalt: "saltsalt12" };

  it("signs with HMAC-SHA256 over sorted non-empty pp_ values", async () => {
    const fields = { pp_b: "2", pp_a: "1", pp_empty: "", other: "x" };
    const expected = createHmac("sha256", creds.integritySalt).update(`${creds.integritySalt}&1&2`).digest("hex").toUpperCase();
    expect(await jazzcashHash(fields, creds.integritySalt)).toBe(expected);
  });

  it("builds a signed hosted-checkout form in paisa", async () => {
    const action = await jazzcash.checkout(creds, "sandbox", {
      ref: "MZTEST1", amount: 1234.5, method: "jazzcash_wallet", description: "Mezbaan table 7",
      returnUrl: "https://x.test/api/payments/jazzcash/return", now: new Date("2026-12-17T10:00:00Z"),
    });
    expect(action.kind).toBe("post");
    if (action.kind !== "post") return;
    expect(action.url).toBe("https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/");
    expect(action.fields).toMatchObject({ pp_Amount: "123450", pp_TxnType: "MWALLET", pp_TxnRefNo: "MZTEST1", pp_TxnDateTime: "20261217150000" });
    expect(await verifyJazzcash(action.fields, creds.integritySalt)).toBe(true);
  });

  it("accepts only correctly signed results", async () => {
    const result: Record<string, string> = { pp_TxnRefNo: "MZTEST1", pp_Amount: "123450", pp_ResponseCode: "000", pp_ResponseMessage: "OK" };
    result.pp_SecureHash = await jazzcashHash(result, creds.integritySalt);
    expect(await verifyJazzcash(result, creds.integritySalt)).toBe(true);
    expect(parseJazzcashResult(result)).toMatchObject({ ref: "MZTEST1", outcome: { status: "paid", amount: 1234.5 } });
    expect(await verifyJazzcash({ ...result, pp_Amount: "100" }, creds.integritySalt)).toBe(false);
    expect(await verifyJazzcash({ ...result, pp_SecureHash: "" }, creds.integritySalt)).toBe(false);
    expect(parseJazzcashResult({ ...result, pp_ResponseCode: "124" }).outcome.status).toBe("pending");
    expect(parseJazzcashResult({ ...result, pp_ResponseCode: "199" }).outcome.status).toBe("failed");
  });
});

describe("Easypaisa", () => {
  it("encrypts the request exactly like AES-128-ECB", async () => {
    const key = "0123456789ABCDEF";
    const plain = easypaisaHashString({ storeId: "123", amount: "10.0", orderRefNum: "MZ1" });
    expect(plain).toBe("amount=10.0&orderRefNum=MZ1&storeId=123");
    const c = createCipheriv("aes-128-ecb", Buffer.from(key), null);
    const expected = Buffer.concat([c.update(plain), c.final()]).toString("base64");
    expect(await aesEcbBase64(plain, key)).toBe(expected);
  });

  it("builds the hosted-checkout redirect", async () => {
    const action = await easypaisa.checkout(
      { storeId: "123", hashKey: "0123456789ABCDEF", username: "u", password: "p", accountNum: "1" }, "sandbox",
      { ref: "MZ1", amount: 500, method: "card", description: "x", returnUrl: "https://x.test/r?ref=MZ1", now: new Date() },
    );
    expect(action.kind).toBe("redirect");
    if (action.kind !== "redirect") return;
    const u = new URL(action.url);
    expect(u.origin + u.pathname).toBe("https://easypaystg.easypaisa.com.pk/easypay/Index.jsf");
    expect(u.searchParams.get("paymentMethod")).toBe("CC_PAYMENT_METHOD");
    expect(u.searchParams.get("merchantHashedReq")).toBeTruthy();
  });

  it("trusts only the inquiry API's answer", () => {
    expect(easypaisaInquiryOutcome({ responseCode: "0000", transactionStatus: "PAID", transactionAmount: "500" }))
      .toMatchObject({ status: "paid", amount: 500 });
    expect(easypaisaInquiryOutcome({ responseCode: "0000", transactionStatus: "FAILED" }).status).toBe("failed");
    expect(easypaisaInquiryOutcome({ responseCode: "0001" }).status).toBe("pending");
  });
});

describe("payment flow (demo store)", () => {
  it("bills only approved, unpaid orders", async () => {
    const repo = new MemoryRepo();
    await repo.openSession(T1.id);
    await repo.placeOrder(T1.id, [{ menuItemId: dish.id, quantity: 1 }]); // not approved yet
    let bill = await repo.getBill(T1.id);
    expect(bill.due).toBe(0);
    expect(bill.awaitingApproval).toBe(1);
    await expect(repo.startPayment({ tableId: T1.id, method: "card", gateway: "demo", mode: "demo", ref: "MZA" })).rejects.toThrow(/Nothing to pay/);
    const { total } = await approvedOrder(repo);
    bill = await repo.getBill(T1.id);
    expect(bill.due).toBe(total);
  });

  it("locks the bill while paying, settles once, and marks orders paid", async () => {
    const repo = new MemoryRepo();
    const { orderId, total } = await approvedOrder(repo);
    const p = await repo.startPayment({ tableId: T1.id, method: "jazzcash_wallet", gateway: "jazzcash", mode: "sandbox", ref: "MZB" });
    expect(p.amount).toBe(total);
    expect((await repo.getGuestView(T1.id)).orders[0].paymentStatus).toBe("pending");
    expect((await repo.getBill(T1.id)).due).toBe(0);

    const first = await repo.settlePayment("MZB", { status: "paid", amount: total, gatewayTxnId: "T1" });
    expect(first.changed).toBe(true);
    expect(first.payment.status).toBe("paid");
    const again = await repo.settlePayment("MZB", { status: "failed" }); // late/duplicate webhook
    expect(again.changed).toBe(false);
    expect(again.payment.status).toBe("paid");
    expect((await repo.getGuestView(T1.id)).orders.find((o) => o.id === orderId)!.paymentStatus).toBe("paid");
  });

  it("rejects a wrong amount and releases the orders on failure", async () => {
    const repo = new MemoryRepo();
    const { total } = await approvedOrder(repo);
    await repo.startPayment({ tableId: T1.id, method: "card", gateway: "jazzcash", mode: "sandbox", ref: "MZC" });
    const r = await repo.settlePayment("MZC", { status: "paid", amount: total - 1 });
    expect(r.payment.status).toBe("failed");
    expect(r.payment.failureReason).toMatch(/Amount mismatch/);
    expect((await repo.getBill(T1.id)).due).toBe(total);

    await repo.startPayment({ tableId: T1.id, method: "card", gateway: "jazzcash", mode: "sandbox", ref: "MZD" });
    await repo.settlePayment("MZD", { status: "failed", reason: "Declined" });
    expect((await repo.getBill(T1.id)).due).toBe(total);
  });

  it("a new attempt cancels the unfinished one", async () => {
    const repo = new MemoryRepo();
    await approvedOrder(repo);
    await repo.startPayment({ tableId: T1.id, method: "card", gateway: "jazzcash", mode: "sandbox", ref: "MZE" });
    await repo.startPayment({ tableId: T1.id, method: "easypaisa_wallet", gateway: "easypaisa", mode: "sandbox", ref: "MZF" });
    expect((await repo.getPayment("MZE"))!.status).toBe("cancelled");
    expect((await repo.getBill(T1.id)).pending?.ref).toBe("MZF");
  });

  it("ignores a repeated webhook event", async () => {
    const repo = new MemoryRepo();
    const e = { gateway: "jazzcash" as const, eventKey: "ipn:MZ1:000:abc", ref: "MZ1", signatureOk: true, payload: {} };
    expect(await repo.logPaymentEvent(e)).toBe(true);
    expect(await repo.logPaymentEvent(e)).toBe(false);
  });

  it("computes a bill from orders", () => {
    const bill = computeBill("s", [], null);
    expect(bill).toMatchObject({ due: 0, paid: 0, awaitingApproval: 0, pending: null });
  });
});

describe("Phase 3 migration (Postgres)", () => {
  it("runs start_payment / settle_payment with the same rules", async () => {
    const db = await freshDb();
    const one = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0];
    await db.query("select open_table_session($1)", [T1.id]);
    const { id } = await one<{ id: string }>("select place_order($1, $2::jsonb) as id",
      [T1.id, JSON.stringify([{ menu_item_id: dish.id, quantity: 2 }])]);
    await expect(db.query("select start_payment($1, 'card', 'jazzcash', 'sandbox', 'MZP1')", [T1.id])).rejects.toThrow(/Nothing to pay/);
    await db.query("select approve_order($1, null, 20)", [id]);
    const { total } = await one<{ total: string }>("select total from orders where id = $1", [id]);

    const p = await one<{ amount: string; status: string }>("select * from start_payment($1, 'jazzcash_wallet', 'jazzcash', 'sandbox', 'MZP1')", [T1.id]);
    expect(Number(p.amount)).toBe(Number(total));
    expect((await one<{ payment_status: string }>("select payment_status from orders where id = $1", [id])).payment_status).toBe("pending");

    const bad = await one<{ r: { changed: boolean } }>("select settle_payment('MZP1', 'paid', 'T', $1, null) as r", [Number(total) + 5]);
    expect(bad.r.changed).toBe(true);
    expect((await one<{ status: string }>("select status::text from payments where merchant_ref = 'MZP1'")).status).toBe("failed");
    expect((await one<{ payment_status: string }>("select payment_status from orders where id = $1", [id])).payment_status).toBe("unpaid");

    await db.query("select start_payment($1, 'card', 'jazzcash', 'sandbox', 'MZP2')", [T1.id]);
    const ok = await one<{ r: { changed: boolean } }>("select settle_payment('MZP2', 'paid', 'T2', $1, null) as r", [Number(total)]);
    expect(ok.r.changed).toBe(true);
    const dup = await one<{ r: { changed: boolean } }>("select settle_payment('MZP2', 'failed', null, null, 'late') as r");
    expect(dup.r.changed).toBe(false);
    expect((await one<{ payment_status: string }>("select payment_status from orders where id = $1", [id])).payment_status).toBe("paid");
    expect((await one<{ status: string }>("select status::text from payments where merchant_ref = 'MZP2'")).status).toBe("paid");

    await db.query("insert into payment_events (gateway, event_key) values ('jazzcash', 'k1')");
    await expect(db.query("insert into payment_events (gateway, event_key) values ('jazzcash', 'k1')")).rejects.toThrow(/duplicate/);
    const s = await one<{ pay_at_counter: boolean; card_gateway: string }>("select pay_at_counter, card_gateway from restaurant_settings where restaurant_id = $1", [RID]);
    expect(s).toEqual({ pay_at_counter: true, card_gateway: "jazzcash" });
    const rls = await one<{ n: number }>("select count(*)::int as n from pg_class where relname in ('restaurant_payment_accounts', 'payment_events') and relrowsecurity");
    expect(rls.n).toBe(2);
  });
});
