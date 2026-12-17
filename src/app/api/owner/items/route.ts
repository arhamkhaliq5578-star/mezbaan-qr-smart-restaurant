import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { handle, json, readJson, requireOwner } from "@/lib/server/http";
import { menuItemSchema } from "@/lib/validation";

export const POST = handle(async (req: NextRequest) => {
  const rid = await requireOwner(req);
  const body = await readJson(req, menuItemSchema);
  const res = await getRepo().saveMenuItem(rid, body);
  await publish(rid, { tableId: null, kind: "menu" });
  return json(res, 201);
});
