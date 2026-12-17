import type { Metadata } from "next";
import { Suspense } from "react";
import { StaffLogin } from "./staff-login";

export const metadata: Metadata = { title: "Staff login" };

export default function StaffLoginPage() {
  return (
    <Suspense>
      <StaffLogin />
    </Suspense>
  );
}
