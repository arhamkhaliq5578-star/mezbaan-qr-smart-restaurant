import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { guestContext, guestTable, handle, HttpError, json } from "@/lib/server/http";

/** "Pay at counter": tells the floor the table wants its bill (same as the waiter call "bill"). */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/pay/counter">) => {
  const repo = getRepo();
  const table = await guestTable(req, (await ctx.params).number);
  const { settings } = await guestContext(table);
  if (!settings.payAtCounter) throw new HttpError("This restaurant takes payment online only.", 403);
  const view = await repo.getGuestView(table.id);
  if (!view.calls.some((c) => c.type === "bill")) {
    await repo.createCall(table.id, "bill", "Pay at counter");
    await publish(table.restaurantId, { tableId: table.id, kind: "call" });
  }
  return json({ ok: true, view: await repo.getGuestView(table.id) }, 201);
});
