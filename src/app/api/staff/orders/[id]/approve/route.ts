import type { NextRequest } from "next/server";
import { getRepo, DomainError } from "@/lib/data";
import { estimateMinutes, stationLoads } from "@/lib/domain/eta";
import { publish } from "@/lib/realtime/server";
import { handle, json, requireStaff } from "@/lib/server/http";
import { uuid } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/staff/orders/[id]/approve">) => {
  await requireStaff(req);
  const id = uuid.parse((await ctx.params).id);
  const repo = getRepo();
  const view = await repo.getStaffView();
  const order = view.orders.find((o) => o.id === id);
  if (!order) throw new DomainError("Unknown order", 404);
  const eta = estimateMinutes(order.items, stationLoads(view.stations, view.orders));
  await repo.approveOrder(id, eta);
  await publish(await repo.restaurantId(), { tableId: order.tableId, kind: "order" });
  return json({ ok: true, etaMinutes: eta });
});
