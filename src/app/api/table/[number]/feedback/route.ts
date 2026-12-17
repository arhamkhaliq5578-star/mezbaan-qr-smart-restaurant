import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { effectiveFeatures } from "@/lib/domain/settings";
import { guestContext, guestTable, handle, HttpError, json, readJson, requireFeature } from "@/lib/server/http";
import { feedbackSchema } from "@/lib/validation";

const recent = new Map<string, number>();

/** Anonymous: nothing about the guest is stored, only the table and the message. */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/feedback">) => {
  const table = await guestTable(req, (await ctx.params).number);
  const { account, settings } = await guestContext(table);
  requireFeature(effectiveFeatures(settings, account.allowedModules), "feedback", "Feedback");
  const body = await readJson(req, feedbackSchema);
  const last = recent.get(table.id) ?? 0;
  if (Date.now() - last < 30_000) throw new HttpError("Thanks! Please wait a moment before sending more.", 429);
  recent.set(table.id, Date.now());
  await getRepo().addFeedback(table.restaurantId, {
    tableId: table.id, rating: body.rating ?? null, category: body.category, message: body.message,
  });
  return json({ ok: true }, 201);
});
