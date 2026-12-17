import type { Metadata } from "next";
import { Suspense } from "react";
import { getRepo } from "@/lib/data";
import { LoginForm } from "@/components/ui/login-form";

export const metadata: Metadata = { title: "Owner login" };

export default function OwnerLoginPage() {
  const demo = getRepo().kind === "memory";
  return (
    <Suspense>
      <LoginForm title="Restaurant owner panel" endpoint="/api/owner/login" fallback="/admin/settings"
        fields={[
          { name: "slug", label: "Restaurant ID", placeholder: "e.g. mezbaan" },
          { name: "pin", label: "Owner PIN", type: "password", inputMode: "numeric" },
        ]}
        hint={demo ? "Demo: restaurant ID mezbaan, PIN 1234" : "Your Restaurant ID and PIN come from Mezbaan."} />
    </Suspense>
  );
}
