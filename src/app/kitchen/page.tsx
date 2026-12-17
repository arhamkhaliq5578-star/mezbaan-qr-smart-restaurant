import type { Metadata } from "next";
import { connection } from "next/server";
import { getRepo } from "@/lib/data";
import { staffRestaurantId } from "@/lib/server/staff-scope";
import { KitchenApp } from "@/components/kitchen/kitchen-app";

export const metadata: Metadata = { title: "Kitchen" };

export default async function KitchenPage() {
  await connection(); // always live data, never prerendered
  return <KitchenApp initial={await getRepo().getStaffView(await staffRestaurantId())} />;
}
