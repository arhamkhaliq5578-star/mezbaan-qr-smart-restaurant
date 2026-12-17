import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { handle, json, requireStaff } from "@/lib/server/http";
import { uuid } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/staff/tables/[id]/close">) => {
  await requireStaff(req);
  const id = uuid.parse((await ctx.params).id);
  const repo = getRepo();
  await repo.closeTable(id);
  await publish(await repo.restaurantId(), { tableId: id, kind: "table" });
  return json({ ok: true });
});
