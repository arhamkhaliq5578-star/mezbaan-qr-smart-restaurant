import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/ui/login-form";

export const metadata: Metadata = { title: "Super admin login" };

export default function SuperLoginPage() {
  return (
    <Suspense>
      <LoginForm title="Platform owner" endpoint="/api/super/login" fallback="/super-admin"
        fields={[{ name: "password", label: "Super admin password", type: "password" }]} />
    </Suspense>
  );
}
