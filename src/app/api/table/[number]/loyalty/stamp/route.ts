import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { effectiveFeatures } from "@/lib/domain/settings";
import { publish } from "@/lib/realtime/server";
import {
  guestContext, guestTable, handle, HttpError, json, readJson, requireFeature, requireInside,
} from "@/lib/server/http";
import { loyaltyStampSchema } from "@/lib/validation";
import { publicMember } from "../public-member";

/**
 * "Enter your phone at checkout": the guest adds today's stamp themselves.
 * Proof of visit: inside the geofence AND an order in this table's current sitting.
 * The cooldown (one stamp per X hours) is enforced by the database.
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/loyalty/stamp">) => {
  const repo = getRepo();
  const table = await guestTable(req, (await ctx.params).number);
  const { account, settings } = await guestContext(table);
  requireFeature(effectiveFeatures(settings, account.allowedModules), "loyalty", "The loyalty program");
  requireInside(req, settings);
  const body = await readJson(req, loyaltyStampSchema);

  const view = await repo.getGuestView(table.id);
  const orders = view.orders.filter((o) => o.status !== "cancelled" && o.status !== "awaiting_approval");
  if (orders.length === 0) throw new HttpError("Your stamp unlocks once staff confirm your order.", 409);

  const member = await repo.findMember(table.restaurantId, body.code ? { code: body.code } : { phone: body.phone });
  if (!member) throw new HttpError("No rewards card found. Sign up first, it takes 10 seconds.", 404);
  const spend = orders.reduce((s, o) => s + o.subtotal, 0);
  const updated = await repo.loyaltyVisit(member.id, body.code ? "self" : "phone", table.id, spend);
  await publish(table.restaurantId, { tableId: null, kind: "loyalty" });
  return json({ member: publicMember(updated) });
});
