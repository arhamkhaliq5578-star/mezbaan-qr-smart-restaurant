import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { guestTable, handle, json } from "@/lib/server/http";

/** First scan opens the table's sitting, so the floor map shows "Ordering". */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/checkin">) => {
  const repo = getRepo();
  const table = await guestTable(req, (await ctx.params).number);
  const wasOpen = table.status !== "available";
  await repo.openSession(table.id);
  if (!wasOpen) await publish(await repo.restaurantId(), { tableId: table.id, kind: "table" });
  return json(await repo.getGuestView(table.id));
});
