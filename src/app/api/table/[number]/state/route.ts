import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { toPublicHub } from "@/lib/domain/settings";
import { connectedGateways } from "@/lib/payments/service";
import { guestContext, guestTable, handle, json } from "@/lib/server/http";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/state">) => {
  const table = await guestTable(req, (await ctx.params).number);
  const { account, settings } = await guestContext(table);
  const view = await getRepo().getGuestView(table.id);
  return json({ ...view, hub: toPublicHub(account.id, account.name, settings, account.allowedModules, await connectedGateways(table.restaurantId)) });
});
