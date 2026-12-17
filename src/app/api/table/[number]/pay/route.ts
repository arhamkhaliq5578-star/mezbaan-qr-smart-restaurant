import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { guestContext, guestTable, handle, json, readJson, requireInside } from "@/lib/server/http";
import { availableMethods, inquireAndApply, startCheckout } from "@/lib/payments/service";
import { startPaymentSchema } from "@/lib/validation";

/** The table's bill, the methods it can use, and (with ?ref=) the state of one payment. */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/pay">) => {
  const repo = getRepo();
  const table = await guestTable(req, (await ctx.params).number);
  const { settings } = await guestContext(table);
  const ref = req.nextUrl.searchParams.get("ref");
  let payment = ref ? await repo.getPayment(ref) : null;
  if (payment && payment.tableId !== table.id) payment = null;
  // Still pending 20 s after the guest came back: ask the gateway directly instead of waiting for its webhook.
  if (payment?.status === "pending" && Date.now() - Date.parse(payment.createdAt) > 20_000) payment = await inquireAndApply(payment);
  return json({
    bill: await repo.getBill(table.id),
    methods: await availableMethods(table.restaurantId, settings),
    counter: settings.payAtCounter,
    payment: payment && {
      ref: payment.ref, status: payment.status, amount: payment.amount, method: payment.method,
      reason: payment.status === "failed" ? "The payment didn't go through. You can try again." : null,
    },
  });
});

/** Start an online payment for the whole bill. Returns how to hand the guest to the gateway. */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/pay">) => {
  const table = await guestTable(req, (await ctx.params).number);
  const { settings } = await guestContext(table);
  requireInside(req, settings);
  const { method } = await readJson(req, startPaymentSchema);
  const { payment, action } = await startCheckout(req, table, settings, method);
  return json({ ref: payment.ref, amount: payment.amount, action }, 201);
});
