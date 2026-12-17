import { getRepo } from "@/lib/data";
import { handle, json } from "@/lib/server/http";

import type { NextRequest } from "next/server";
import { uuid } from "@/lib/validation";

/** Public menu. ?restaurant=<id> for a specific restaurant (Phase 2 multi-restaurant). */
export const GET = handle(async (req: NextRequest) => {
  const r = req.nextUrl.searchParams.get("restaurant");
  return json(await getRepo().getMenu(r ? uuid.parse(r) : undefined));
});
