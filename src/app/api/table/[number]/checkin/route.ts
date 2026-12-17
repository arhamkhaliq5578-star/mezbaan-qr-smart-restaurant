import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { guestContext, guestTable, handle, json } from "@/lib/server/http";
import { scanSchema } from "@/lib/validation";

/** First scan opens the table's sitting, so the floor map shows "Ordering". */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/checkin">) => {
  const repo = getRepo();
  const table = await guestTable(req, (await ctx.params).number);
  await guestContext(table);
  const { source } = scanSchema.parse(await req.json().catch(() => ({})));
  await repo.recordScan(table.restaurantId, table.id, source); // NFC tap vs QR scan analytics
  const wasOpen = table.status !== "available";
  await repo.openSession(table.id);
  if (!wasOpen) await publish(table.restaurantId, { tableId: table.id, kind: "table" });
  return json(await repo.getGuestView(table.id));
});
