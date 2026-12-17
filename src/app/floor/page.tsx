import type { Metadata } from "next";
import { connection } from "next/server";
import { getRepo } from "@/lib/data";
import { staffRestaurantId } from "@/lib/server/staff-scope";
import { FloorApp } from "@/components/floor/floor-app";

export const metadata: Metadata = { title: "Floor map" };

export default async function FloorPage() {
  await connection(); // always live data, never prerendered
  return <FloorApp initial={await getRepo().getStaffView(await staffRestaurantId())} />;
}
