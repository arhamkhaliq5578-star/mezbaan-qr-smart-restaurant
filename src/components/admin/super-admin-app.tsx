"use client";

import { useState } from "react";
import { MODULE_LABEL, MODULES, PLANS, type Module, type PlatformRestaurant } from "@/lib/domain/settings";
import { api } from "@/components/ui/api";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useRouter } from "next/navigation";

const input = "w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand/40";

export function SuperAdminApp({ initial }: { initial: PlatformRestaurant[] }) {
  const router = useRouter();
  const [list, setList] = useState(initial);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [showNew, setShowNew] = useState(false);

  const reload = async () => setList((await api<{ restaurants: PlatformRestaurant[] }>("/api/super/restaurants")).restaurants);
  const say = (ok: boolean, text: string) => {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 3500);
  };

  const totals = list.reduce(
    (t, r) => ({
      active: t.active + (r.status === "active" ? 1 : 0),
      tables: t.tables + r.stats.tables,
      activeTables: t.activeTables + r.stats.activeTables,
      members: t.members + r.stats.loyaltyMembers,
      orders: t.orders + r.stats.ordersToday,
      nfc: t.nfc + r.stats.scansNfc,
      qr: t.qr + r.stats.scansQr,
    }),
    { active: 0, tables: 0, activeTables: 0, members: 0, orders: 0, nfc: 0, qr: 0 },
  );

  return (
    <div className="mx-auto max-w-6xl p-4">
      <header className="flex flex-wrap items-center gap-3 py-2">
        <p className="text-xl font-black text-brand">Mezbaan</p>
        <h1 className="text-lg font-semibold">Platform owner</h1>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => setShowNew((v) => !v)} className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-brand-ink">+ Add restaurant</button>
          <button onClick={async () => { await fetch("/api/super/login", { method: "DELETE" }); router.replace("/super-admin/login"); router.refresh(); }}
            className="rounded-full px-3 py-2 text-sm text-muted hover:bg-surface-2">Log out</button>
          <ThemeToggle />
        </div>
      </header>

      <section className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Restaurants" value={list.length} sub={`${totals.active} active`} />
        <Kpi label="Active tables now" value={totals.activeTables} sub={`of ${totals.tables}`} />
        <Kpi label="Loyalty members" value={totals.members} />
        <Kpi label="Orders today" value={totals.orders} />
        <Kpi label="NFC taps" value={totals.nfc} />
        <Kpi label="QR scans" value={totals.qr} />
      </section>

      {showNew && <NewRestaurant onDone={async (msg) => { await reload(); setShowNew(false); say(true, msg); }} onError={(m) => say(false, m)} />}

      <section className="mt-6 space-y-3">
        {list.map((r) => (
          <RestaurantRow key={r.id} r={r} onSaved={async (m) => { await reload(); say(true, m); }} onError={(m) => say(false, m)} />
        ))}
      </section>

      {toast && (
        <div role="status" className={`fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2.5 text-sm font-medium shadow-xl ${toast.ok ? "bg-ink text-bg" : "bg-red-600 text-white"}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value.toLocaleString()}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  );
}

function ModulePicker({ value, onChange }: { value: Module[]; onChange: (m: Module[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {MODULES.map((m) => {
        const on = value.includes(m);
        return (
          <button type="button" key={m} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== m) : [...value, m])}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "border-line text-muted"}`}>
            {on ? "✓ " : ""}{MODULE_LABEL[m]}
          </button>
        );
      })}
    </div>
  );
}

function RestaurantRow({ r, onSaved, onError }: { r: PlatformRestaurant; onSaved: (m: string) => void; onError: (m: string) => void }) {
  const [draft, setDraft] = useState({ name: r.name, plan: r.plan, ownerEmail: r.ownerEmail ?? "", allowedModules: r.allowedModules, ownerPin: "" });
  const [busy, setBusy] = useState(false);
  const dirty = draft.name !== r.name || draft.plan !== r.plan || draft.ownerEmail !== (r.ownerEmail ?? "") ||
    draft.allowedModules.join() !== r.allowedModules.join() || draft.ownerPin !== "";

  const patch = async (body: object, msg: string) => {
    setBusy(true);
    try {
      await api(`/api/super/restaurants/${r.id}`, { method: "PATCH", body });
      setDraft((d) => ({ ...d, ownerPin: "" }));
      onSaved(msg);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`rounded-3xl border bg-surface p-4 ${r.status === "suspended" ? "border-red-300 opacity-80" : "border-line"}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold">{r.name}</h2>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-xs">{r.slug}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.status === "active" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200"}`}>{r.status}</span>
            {!r.hasOwnerPin && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">no owner PIN</span>}
          </div>
          <p className="mt-1 text-xs text-muted">
            {r.stats.tables} tables · {r.stats.activeTables} active now · {r.stats.loyaltyMembers} members · {r.stats.ordersToday} orders today · {r.stats.scansNfc} NFC / {r.stats.scansQr} QR
          </p>
        </div>
        <button disabled={busy} onClick={() => {
          const next = r.status === "active" ? "suspended" : "active";
          if (next === "active" || confirm(`Suspend ${r.name}? Guests won't be able to order and the owner can't log in.`)) {
            void patch({ status: next }, `${r.name} ${next === "active" ? "activated" : "suspended"}`);
          }
        }} className={`rounded-xl px-3 py-2 text-sm font-semibold ${r.status === "active" ? "border border-red-300 text-red-700" : "bg-emerald-600 text-white"}`}>
          {r.status === "active" ? "Suspend" : "Activate"}
        </button>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-4">
        <label className="text-xs text-muted">Name<input className={input} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
        <label className="text-xs text-muted">Owner email<input className={input} type="email" value={draft.ownerEmail} onChange={(e) => setDraft({ ...draft, ownerEmail: e.target.value })} /></label>
        <label className="text-xs text-muted">Plan
          <select className={input} value={draft.plan} onChange={(e) => setDraft({ ...draft, plan: e.target.value as typeof draft.plan })}>
            {PLANS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">New owner PIN<input className={input} inputMode="numeric" placeholder="leave blank to keep" value={draft.ownerPin} onChange={(e) => setDraft({ ...draft, ownerPin: e.target.value.replace(/\D/g, "") })} /></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="text-xs text-muted">Modules</span>
        <ModulePicker value={draft.allowedModules} onChange={(m) => setDraft({ ...draft, allowedModules: m })} />
        <button disabled={!dirty || busy} onClick={() => patch({
          name: draft.name, plan: draft.plan, ownerEmail: draft.ownerEmail, allowedModules: draft.allowedModules,
          ...(draft.ownerPin ? { ownerPin: draft.ownerPin } : {}),
        }, `${draft.name} saved`)} className="ml-auto rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40">Save</button>
      </div>
    </article>
  );
}

function NewRestaurant({ onDone, onError }: { onDone: (m: string) => void; onError: (m: string) => void }) {
  const [f, setF] = useState({ name: "", slug: "", ownerEmail: "", plan: "pro", ownerPin: "", tableCount: 10, allowedModules: ["loyalty", "nfc_qr"] as Module[] });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/api/super/restaurants", { body: f });
      onDone(`${f.name} created. Owner logs in at /admin with ID "${f.slug}" and their PIN.`);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const autoSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return (
    <form onSubmit={submit} className="animate-pop mt-4 rounded-3xl border-2 border-brand/40 bg-surface p-4">
      <h2 className="font-semibold">New restaurant</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <label className="text-xs text-muted">Restaurant name<input required className={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: f.slug || autoSlug(e.target.value) })} /></label>
        <label className="text-xs text-muted">Restaurant ID (slug)<input required className={input} value={f.slug} onChange={(e) => setF({ ...f, slug: autoSlug(e.target.value) })} /></label>
        <label className="text-xs text-muted">Owner email<input className={input} type="email" value={f.ownerEmail} onChange={(e) => setF({ ...f, ownerEmail: e.target.value })} /></label>
        <label className="text-xs text-muted">Plan
          <select className={input} value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>{PLANS.map((p) => <option key={p}>{p}</option>)}</select>
        </label>
        <label className="text-xs text-muted">Owner PIN (4-12 digits)<input required className={input} inputMode="numeric" value={f.ownerPin} onChange={(e) => setF({ ...f, ownerPin: e.target.value.replace(/\D/g, "") })} /></label>
        <label className="text-xs text-muted">Number of tables<input className={input} type="number" min={1} max={200} value={f.tableCount} onChange={(e) => setF({ ...f, tableCount: Number(e.target.value) })} /></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="text-xs text-muted">Modules</span>
        <ModulePicker value={f.allowedModules} onChange={(m) => setF({ ...f, allowedModules: m })} />
        <button disabled={busy} className="ml-auto rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-brand-ink disabled:opacity-50">{busy ? "Creating…" : "Create restaurant"}</button>
      </div>
    </form>
  );
}
