import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { handle, json, readJson, requireOwner } from "@/lib/server/http";
import { categorySchema } from "@/lib/validation";

export const POST = handle(async (req: NextRequest) => {
  const rid = await requireOwner(req);
  const body = await readJson(req, categorySchema);
  const res = await getRepo().saveCategory(rid, body);
  await publish(rid, { tableId: null, kind: "menu" });
  return json(res, 201);
});
