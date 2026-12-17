import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { assertOwnTable, handle, json, readJson, requireStaff } from "@/lib/server/http";
import { advanceItemSchema, uuid } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/staff/items/[id]">) => {
  const rid = await requireStaff(req);
  const id = uuid.parse((await ctx.params).id);
  const { to } = await readJson(req, advanceItemSchema);
  const repo = getRepo();
  const tableId = await repo.tableOf({ itemId: id });
  await assertOwnTable(rid, tableId);
  await repo.advanceItem(id, to);
  await publish(rid, { tableId, kind: "item" });
  return json({ ok: true });
});
