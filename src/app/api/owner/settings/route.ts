import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { publish } from "@/lib/realtime/server";
import { handle, json, readJson, requireOwner } from "@/lib/server/http";
import { settingsPatchSchema } from "@/lib/validation";

export const GET = handle(async (req: NextRequest) => {
  const rid = await requireOwner(req);
  return json({ settings: await getRepo().getSettings(rid) });
});

/** Saves and pings every open guest hub, so changes show up live. */
export const PUT = handle(async (req: NextRequest) => {
  const rid = await requireOwner(req);
  const patch = await readJson(req, settingsPatchSchema);
  const settings = await getRepo().updateSettings(rid, patch);
  await publish(rid, { tableId: null, kind: "settings" });
  return json({ settings });
});
