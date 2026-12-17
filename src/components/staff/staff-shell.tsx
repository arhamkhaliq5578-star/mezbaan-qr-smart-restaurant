"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { LiveDot } from "@/components/ui/live-dot";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export function StaffShell({ title, live, actions, children }: {
  title: string; live: boolean; actions?: ReactNode; children: ReactNode;
}) {
  const path = usePathname();
  const router = useRouter();
  const logout = async () => {
    await fetch("/api/staff/login", { method: "DELETE" });
    router.push("/staff/login");
  };
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-bg/95 px-4 py-3 backdrop-blur">
        <Link href="/" className="text-lg font-black tracking-tight text-brand">Mezbaan</Link>
        <h1 className="text-lg font-semibold">{title}</h1>
        <LiveDot live={live} />
        <nav className="ml-auto flex items-center gap-1 text-sm">
          {[["/floor", "Floor map"], ["/kitchen", "Kitchen"]].map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className={`rounded-full px-3 py-1.5 font-medium ${path === href ? "bg-ink text-bg" : "text-muted hover:bg-surface-2"}`}
            >
              {label}
            </Link>
          ))}
          {actions}
          <button onClick={logout} className="rounded-full px-3 py-1.5 text-muted hover:bg-surface-2">Log out</button>
          <ThemeToggle />
        </nav>
      </header>
      {children}
    </div>
  );
}
