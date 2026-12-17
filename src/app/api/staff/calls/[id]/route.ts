import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { handle, json, readJson, requireStaff } from "@/lib/server/http";
import { updateCallSchema, uuid } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/staff/calls/[id]">) => {
  await requireStaff(req);
  const id = uuid.parse((await ctx.params).id);
  const { status } = await readJson(req, updateCallSchema);
  const repo = getRepo();
  await repo.updateCall(id, status);
  await publish(await repo.restaurantId(), { tableId: await repo.tableOf({ callId: id }), kind: "call" });
  return json({ ok: true });
});
