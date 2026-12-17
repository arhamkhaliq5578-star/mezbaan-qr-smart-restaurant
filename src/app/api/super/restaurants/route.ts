import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { handle, json, readJson, requireSuperAdmin } from "@/lib/server/http";
import { newRestaurantSchema } from "@/lib/validation";

export const GET = handle(async (req: NextRequest) => {
  await requireSuperAdmin(req);
  return json({ restaurants: await getRepo().listRestaurants() });
});

export const POST = handle(async (req: NextRequest) => {
  await requireSuperAdmin(req);
  const body = await readJson(req, newRestaurantSchema);
  return json(await getRepo().createRestaurant(body), 201);
});
