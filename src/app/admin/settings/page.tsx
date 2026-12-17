import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { OwnerApp } from "@/components/admin/owner-app";
import { DemoBanner } from "@/components/admin/demo-banner";
import { OWNER_COOKIE, readSession } from "@/lib/server/sessions";

export const metadata: Metadata = { title: "Restaurant settings" };

export default async function OwnerSettingsPage() {
  const rid = await readSession((await cookies()).get(OWNER_COOKIE)?.value);
  if (!rid) redirect("/admin/login");
  const repo = getRepo();
  const account = await repo.getAccount(rid);
  if (!account || account.status === "suspended") redirect("/admin/login");
  return (
    <>
      <DemoBanner />
      <OwnerApp initialSettings={await repo.getSettings(rid)} restaurantName={account.name} />
    </>
  );
}
