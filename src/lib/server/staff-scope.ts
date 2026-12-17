import "server-only";
import { cookies } from "next/headers";
import { getRepo } from "@/lib/data";
import { OWNER_COOKIE, readSession } from "./sessions";

/** Restaurant for staff pages: the logged-in owner's, otherwise this deployment's default. */
export async function staffRestaurantId(): Promise<string> {
  const owner = await readSession((await cookies()).get(OWNER_COOKIE)?.value);
  return owner ?? getRepo().restaurantId();
}
