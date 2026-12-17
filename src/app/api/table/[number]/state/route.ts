import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { guestTable, handle, json } from "@/lib/server/http";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/table/[number]/state">) => {
  const table = await guestTable(req, (await ctx.params).number);
  return json(await getRepo().getGuestView(table.id));
});
