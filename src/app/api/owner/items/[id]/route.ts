import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { handle, json, readJson, requireOwner } from "@/lib/server/http";
import { menuItemSchema, uuid } from "@/lib/validation";

export const PUT = handle(async (req: NextRequest, ctx: RouteContext<"/api/owner/items/[id]">) => {
  const rid = await requireOwner(req);
  const id = uuid.parse((await ctx.params).id);
  const body = await readJson(req, menuItemSchema);
  await getRepo().saveMenuItem(rid, { ...body, id });
  await publish(rid, { tableId: null, kind: "menu" });
  return json({ id });
});

export const DELETE = handle(async (req: NextRequest, ctx: RouteContext<"/api/owner/items/[id]">) => {
  const rid = await requireOwner(req);
  await getRepo().deleteMenuItem(rid, uuid.parse((await ctx.params).id));
  await publish(rid, { tableId: null, kind: "menu" });
  return json({ ok: true });
});
