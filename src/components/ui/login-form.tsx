"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api } from "./api";

/** Shared login card for the owner panel and super admin. */
export function LoginForm({ title, endpoint, fields, fallback, hint }: {
  title: string;
  endpoint: string;
  fields: { name: string; label: string; type?: string; inputMode?: "numeric" | "text"; placeholder?: string }[];
  fallback: string;
  hint?: string;
}) {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(endpoint, { body: values });
      router.replace(target);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-3xl border border-line bg-surface p-6 shadow-sm">
        <div className="text-center">
          <p className="text-2xl font-black text-brand">Mezbaan</p>
          <h1 className="mt-1 font-semibold">{title}</h1>
        </div>
        {fields.map((f, i) => (
          <label key={f.name} className="block">
            <span className="text-sm text-muted">{f.label}</span>
            <input
              type={f.type ?? "text"} inputMode={f.inputMode} placeholder={f.placeholder} autoFocus={i === 0} required
              value={values[f.name] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              className="mt-1 w-full rounded-2xl border border-line bg-bg px-4 py-3 outline-none focus:ring-2 focus:ring-brand/40"
            />
          </label>
        ))}
        {error && <p role="alert" className="text-center text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="w-full rounded-2xl bg-brand py-3 font-semibold text-brand-ink disabled:opacity-50">
          {busy ? "Checking…" : "Log in"}
        </button>
        {hint && <p className="text-center text-xs text-muted">{hint}</p>}
      </form>
    </main>
  );
}
