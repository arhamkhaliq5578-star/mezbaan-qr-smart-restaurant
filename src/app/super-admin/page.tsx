import type { Metadata } from "next";
import { connection } from "next/server";
import { getRepo } from "@/lib/data";
import { SuperAdminApp } from "@/components/admin/super-admin-app";
import { DemoBanner } from "@/components/admin/demo-banner";

export const metadata: Metadata = { title: "Super admin" };

export default async function SuperAdminPage() {
  await connection();
  return (
    <>
      <DemoBanner />
      <SuperAdminApp initial={await getRepo().listRestaurants()} />
    </>
  );
}
