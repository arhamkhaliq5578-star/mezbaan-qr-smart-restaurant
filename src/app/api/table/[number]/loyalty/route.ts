import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { effectiveFeatures } from "@/lib/domain/settings";
import { publish } from "@/lib/realtime/server";
import { guestContext, guestTable, handle, HttpError, json, readJson, requireFeature } from "@/lib/server/http";
import { loyaltySignupSchema } from "@/lib/validation";
import { publicMember } from "./public-member";

/** The guest's own card, looked up by the card code saved on their phone. */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/loyalty">) => {
  const table = await guestTable(req, (await ctx.params).number);
  const { account, settings } = await guestContext(table);
  requireFeature(effectiveFeatures(settings, account.allowedModules), "loyalty", "The loyalty program");
  const code = req.nextUrl.searchParams.get("code") ?? "";
  const member = code ? await getRepo().findMember(table.restaurantId, { code }) : null;
  if (!member) throw new HttpError("Card not found", 404);
  return json({ member: publicMember(member) });
});

/** First-time signup: phone (unique per restaurant) + name -> card with a personal QR code. */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/loyalty">) => {
  const table = await guestTable(req, (await ctx.params).number);
  const { account, settings } = await guestContext(table);
  requireFeature(effectiveFeatures(settings, account.allowedModules), "loyalty", "The loyalty program");
  const { phone, name } = await readJson(req, loyaltySignupSchema);
  const member = await getRepo().loyaltySignup(table.restaurantId, phone, name);
  await publish(table.restaurantId, { tableId: null, kind: "loyalty" });
  return json({ member: publicMember(member) }, 201);
});
