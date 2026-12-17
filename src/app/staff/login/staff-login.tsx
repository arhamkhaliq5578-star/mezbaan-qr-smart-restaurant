"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/components/ui/api";

export function StaffLogin() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/floor";
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,12}$/.test(pin)) return setError("Enter your 4 to 12 digit staff PIN");
    setBusy(true);
    setError(null);
    try {
      await api("/api/staff/login", { body: { pin } });
      router.replace(target);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-xs space-y-4 rounded-3xl border border-line bg-surface p-6 shadow-sm">
        <div className="text-center">
          <p className="text-2xl font-black text-brand">Mezbaan</p>
          <h1 className="mt-1 font-semibold">Staff login</h1>
        </div>
        <label className="block">
          <span className="text-sm text-muted">Staff PIN</span>
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={12}
            aria-invalid={!!error}
            className="mt-1 w-full rounded-2xl border border-line bg-bg px-4 py-3 text-center font-mono text-2xl tracking-[0.4em] outline-none focus:ring-2 focus:ring-brand/40"
          />
        </label>
        {error && <p role="alert" className="text-center text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="w-full rounded-2xl bg-brand py-3 font-semibold text-brand-ink disabled:opacity-50">
          {busy ? "Checking…" : "Unlock"}
        </button>
      </form>
    </main>
  );
}
