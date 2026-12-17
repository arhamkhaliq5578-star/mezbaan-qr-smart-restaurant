import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { handle, json, requireStaff } from "@/lib/server/http";

export const GET = handle(async (req: NextRequest) => {
  const rid = await requireStaff(req);
  return json(await getRepo().getStaffView(rid));
});
