import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { guestTable, handle, json, readJson } from "@/lib/server/http";
import { placeOrderSchema } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/orders">) => {
  const repo = getRepo();
  const table = await guestTable(req, (await ctx.params).number);
  const body = await readJson(req, placeOrderSchema);
  const { orderId } = await repo.placeOrder(table.id, body.lines, body.notes);
  await publish(await repo.restaurantId(), { tableId: table.id, kind: "order" });
  return json({ orderId, view: await repo.getGuestView(table.id) }, 201);
});
