import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { handle, json, readJson, requireSuperAdmin } from "@/lib/server/http";
import { restaurantPatchSchema, uuid } from "@/lib/validation";

export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/super/restaurants/[id]">) => {
  await requireSuperAdmin(req);
  const id = uuid.parse((await ctx.params).id);
  await getRepo().updateRestaurant(id, await readJson(req, restaurantPatchSchema));
  await publish(id, { tableId: null, kind: "settings" }); // modules or suspension change what guests see
  return json({ ok: true });
});
