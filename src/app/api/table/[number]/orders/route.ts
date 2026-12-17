import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { guestContext, guestTable, handle, json, readJson, requireInside } from "@/lib/server/http";
import { placeOrderSchema } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/orders">) => {
  const repo = getRepo();
  const table = await guestTable(req, (await ctx.params).number);
  const { settings } = await guestContext(table);
  requireInside(req, settings);
  const body = await readJson(req, placeOrderSchema);
  const { orderId } = await repo.placeOrder(table.id, body.lines, body.notes);
  await publish(table.restaurantId, { tableId: table.id, kind: "order" });
  return json({ orderId, view: await repo.getGuestView(table.id) }, 201);
});
