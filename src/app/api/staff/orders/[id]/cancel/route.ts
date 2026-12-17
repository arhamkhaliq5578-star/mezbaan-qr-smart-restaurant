import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { assertOwnTable, handle, json, requireStaff } from "@/lib/server/http";
import { uuid } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/staff/orders/[id]/cancel">) => {
  const rid = await requireStaff(req);
  const id = uuid.parse((await ctx.params).id);
  const repo = getRepo();
  const tableId = await repo.tableOf({ orderId: id });
  await assertOwnTable(rid, tableId);
  await repo.cancelOrder(id);
  await publish(rid, { tableId, kind: "order" });
  return json({ ok: true });
});
