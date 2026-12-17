import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { handle, json, readJson, requireStaff } from "@/lib/server/http";
import { advanceItemSchema, uuid } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/staff/items/[id]">) => {
  await requireStaff(req);
  const id = uuid.parse((await ctx.params).id);
  const { to } = await readJson(req, advanceItemSchema);
  const repo = getRepo();
  await repo.advanceItem(id, to);
  await publish(await repo.restaurantId(), { tableId: await repo.tableOf({ itemId: id }), kind: "item" });
  return json({ ok: true });
});
