import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { effectiveFeatures } from "@/lib/domain/settings";
import { guestContext, guestTable, handle, json, readJson, requireFeature, requireInside } from "@/lib/server/http";
import { waiterCallSchema } from "@/lib/validation";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/calls">) => {
  const repo = getRepo();
  const table = await guestTable(req, (await ctx.params).number);
  const { account, settings } = await guestContext(table);
  requireFeature(effectiveFeatures(settings, account.allowedModules), "callWaiter", "Call waiter");
  requireInside(req, settings);
  const body = await readJson(req, waiterCallSchema);
  const { callId } = await repo.createCall(table.id, body.type, body.note);
  await publish(table.restaurantId, { tableId: table.id, kind: "call" });
  return json({ callId, view: await repo.getGuestView(table.id) }, 201);
});
