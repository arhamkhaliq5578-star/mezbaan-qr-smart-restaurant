"use client";

import { useCallback, useEffect, useState } from "react";
import { formatMoney } from "@/lib/domain/pricing";
import {
  FEATURE_LABEL, FEATURE_MODULE, FEATURES, type Feedback, type LoyaltyMember, type Module, type OwnerStats,
  type RestaurantSettings,
} from "@/lib/domain/settings";
import { ALLERGENS, DIETARY_TAGS, SPICE_LEVELS, type Menu, type MenuItem } from "@/lib/domain/types";
import { ALLERGEN_LABEL, SPICE_LABEL, TAG_LABEL } from "@/components/ui/badges";
import { api } from "@/components/ui/api";
import { DishArt } from "@/components/ui/dish-art";
import { Sheet } from "@/components/ui/sheet";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { PaymentsPanel } from "./payments-panel";
import { useRouter } from "next/navigation";

type Tab = "features" | "branding" | "loyalty" | "location" | "payments" | "menu" | "insights";
const TABS: [Tab, string][] = [
  ["features", "Features"], ["branding", "Branding & Wi-Fi"], ["loyalty", "Loyalty"],
  ["location", "Location"], ["payments", "Payments"], ["menu", "Menu"], ["insights", "Insights"],
];
interface Overview {
  account: { id: string; name: string; slug: string; plan: string; allowedModules: Module[] };
  menu: Menu;
  stats: OwnerStats;
  members: LoyaltyMember[];
  feedback: Feedback[];
  tables: { id: string; number: number; qrToken: string; zone: string }[];
}
const field = "mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:ring-2 focus:ring-brand/40";

/** Shrinks an uploaded image in the browser and returns a data URL, so no storage bucket is needed. */
async function imageToDataUrl(file: File, max: number): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/webp", 0.82);
  if (url.length > 290_000) throw new Error("That image is too detailed. Try a smaller one.");
  return url;
}

export function OwnerApp({ initialSettings, restaurantName }: { initialSettings: RestaurantSettings; restaurantName: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("features");
  const [saved, setSaved] = useState(initialSettings);
  const [s, setS] = useState(initialSettings);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(s) !== JSON.stringify(saved);

  const say = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 3500);
  }, []);
  const loadOverview = useCallback(async () => {
    try {
      setOverview(await api<Overview>("/api/owner/overview"));
    } catch (e) {
      say(false, (e as Error).message);
    }
  }, [say]);
  useEffect(() => {
    let live = true;
    api<Overview>("/api/owner/overview")
      .then((o) => { if (live) setOverview(o); })
      .catch((e: Error) => say(false, e.message));
    return () => { live = false; };
  }, [say]);

  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ settings: RestaurantSettings }>("/api/owner/settings", { method: "PUT", body: s });
      setSaved(r.settings);
      setS(r.settings);
      say(true, "Saved. Guests see the change right away.");
    } catch (e) {
      say(false, (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const set = <K extends keyof RestaurantSettings>(k: K, v: RestaurantSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const allowed = overview?.account.allowedModules ?? [];
  const sample = overview?.tables[0];

  return (
    <div className="mx-auto max-w-5xl p-4 pb-28">
      <header className="flex flex-wrap items-center gap-3 py-2">
        <p className="text-xl font-black text-brand">Mezbaan</p>
        <h1 className="text-lg font-semibold">{restaurantName}</h1>
        <div className="ml-auto flex items-center gap-1 text-sm">
          <a href="/floor" className="rounded-full px-3 py-1.5 text-muted hover:bg-surface-2">Floor map</a>
          <a href="/kitchen" className="rounded-full px-3 py-1.5 text-muted hover:bg-surface-2">Kitchen</a>
          {sample && <a href={`/table/${sample.number}?k=${sample.qrToken}&source=link`} target="_blank" className="rounded-full px-3 py-1.5 text-muted hover:bg-surface-2">Preview guest view ↗</a>}
          <button onClick={async () => { await fetch("/api/owner/login", { method: "DELETE" }); router.replace("/admin/login"); router.refresh(); }} className="rounded-full px-3 py-1.5 text-muted hover:bg-surface-2">Log out</button>
          <ThemeToggle />
        </div>
      </header>

      <nav className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4" aria-label="Settings sections">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${tab === id ? "bg-ink text-bg" : "bg-surface-2 text-muted"}`}>{label}</button>
        ))}
      </nav>

      <main className="mt-5">
        {tab === "features" && (
          <Section title="What guests see at the table" hint="Turn cards on or off. Changes apply instantly after you save.">
            <div className="grid gap-3 sm:grid-cols-2">
              {FEATURES.map((f) => {
                const mod = FEATURE_MODULE[f];
                const locked = !!mod && overview !== null && !allowed.includes(mod);
                return (
                  <Toggle key={f} label={FEATURE_LABEL[f].label} hint={locked ? "Not in your plan. Contact Mezbaan to unlock." : FEATURE_LABEL[f].hint}
                    checked={s.features[f] && !locked} disabled={locked}
                    onChange={(v) => setS((x) => ({ ...x, features: { ...x.features, [f]: v } }))} />
                );
              })}
            </div>
          </Section>
        )}

        {tab === "branding" && (
          <div className="space-y-6">
            <Section title="Branding">
              <div className="flex flex-wrap items-center gap-4">
                {s.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- owner-uploaded logo
                  <img src={s.logoUrl} alt="Logo" className="size-20 rounded-2xl border border-line bg-white object-contain p-1" />
                ) : <span className="grid size-20 place-items-center rounded-2xl bg-surface-2 text-xs text-muted">No logo</span>}
                <label className="cursor-pointer rounded-xl border border-line px-4 py-2 text-sm font-semibold">
                  Upload logo
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try { set("logoUrl", await imageToDataUrl(file, 256)); } catch (err) { say(false, (err as Error).message); }
                  }} />
                </label>
                {s.logoUrl && <button onClick={() => set("logoUrl", null)} className="text-sm text-muted underline">Remove</button>}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Text label="Name shown to guests" value={s.displayName} onChange={(v) => set("displayName", v)} />
                <Text label="Tagline" value={s.tagline} onChange={(v) => set("tagline", v)} />
                <Color label="Brand colour" value={s.brandColor} onChange={(v) => set("brandColor", v)} />
                <Color label="Accent colour" value={s.accentColor} onChange={(v) => set("accentColor", v)} />
              </div>
            </Section>
            <Section title="Wi-Fi">
              <div className="grid gap-3 sm:grid-cols-2">
                <Text label="Network name (SSID)" value={s.wifiSsid} onChange={(v) => set("wifiSsid", v)} />
                <Text label="Password" value={s.wifiPassword} onChange={(v) => set("wifiPassword", v)} />
              </div>
            </Section>
            <Section title="Links" hint="Must start with https://">
              <div className="grid gap-3 sm:grid-cols-2">
                <Text label="Google review link" value={s.googleReviewUrl} onChange={(v) => set("googleReviewUrl", v)} placeholder="https://g.page/r/…/review" />
                <Text label="Instagram" value={s.instagramUrl} onChange={(v) => set("instagramUrl", v)} placeholder="https://instagram.com/…" />
                <Text label="YouTube" value={s.youtubeUrl} onChange={(v) => set("youtubeUrl", v)} placeholder="https://youtube.com/@…" />
                <Text label="Facebook" value={s.facebookUrl} onChange={(v) => set("facebookUrl", v)} placeholder="https://facebook.com/…" />
                <Text label="TikTok" value={s.tiktokUrl} onChange={(v) => set("tiktokUrl", v)} placeholder="https://tiktok.com/@…" />
              </div>
            </Section>
          </div>
        )}

        {tab === "loyalty" && (
          <Section title="Loyalty rules" hint={s.features.loyalty ? undefined : "The loyalty card is switched off in Features."}>
            <div className="grid gap-2 sm:grid-cols-3">
              {([["stamps", "Stamp card", "Buy X visits, get 1 free"], ["points", "Points", "Points per Rs 100 spent"], ["tiers", "Tiers", "Silver and Gold perks"]] as const).map(([id, label, hint]) => (
                <button key={id} onClick={() => set("loyaltyMode", id)} aria-pressed={s.loyaltyMode === id}
                  className={`rounded-2xl border-2 p-3 text-left ${s.loyaltyMode === id ? "border-brand bg-brand/5" : "border-line"}`}>
                  <p className="font-semibold">{label}</p><p className="text-xs text-muted">{hint}</p>
                </button>
              ))}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {s.loyaltyMode === "stamps" && <>
                <Num label="Stamps for a reward" value={s.stampsRequired} min={2} max={50} onChange={(v) => set("stampsRequired", v)} />
                <Text label="Reward" value={s.stampReward} onChange={(v) => set("stampReward", v ?? "")} />
              </>}
              {s.loyaltyMode === "points" && <>
                <Num label="Points per Rs 100" value={s.pointsPer100} min={1} max={1000} onChange={(v) => set("pointsPer100", v)} />
                <Num label="Points needed for reward" value={s.pointsRewardAt} min={1} onChange={(v) => set("pointsRewardAt", v)} />
                <Text label="Reward" value={s.pointsReward} onChange={(v) => set("pointsReward", v ?? "")} />
              </>}
              {s.loyaltyMode === "tiers" && <>
                <Num label="Visits for Silver" value={s.tierSilverVisits} min={1} onChange={(v) => set("tierSilverVisits", v)} />
                <Text label="Silver perk" value={s.tierSilverPerk} onChange={(v) => set("tierSilverPerk", v ?? "")} />
                <Num label="Visits for Gold" value={s.tierGoldVisits} min={2} onChange={(v) => set("tierGoldVisits", v)} />
                <Text label="Gold perk" value={s.tierGoldPerk} onChange={(v) => set("tierGoldPerk", v ?? "")} />
              </>}
              <Num label="Hours between stamps (stops double stamping)" value={s.stampCooldownHours} min={0} max={720} onChange={(v) => set("stampCooldownHours", v)} />
            </div>
          </Section>
        )}

        {tab === "location" && (
          <Section title="In-restaurant only (geofence)" hint="Guests can always read the menu. Ordering, calling a waiter and earning points only work inside this circle.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Toggle label="Only allow at the restaurant" hint="Uses the guest's phone location" checked={s.geofenceEnabled} onChange={(v) => set("geofenceEnabled", v)} />
              <Toggle label="Testing mode (bypass)" hint="Lets you try everything from home. Turn off before opening." checked={s.geofenceBypass} onChange={(v) => set("geofenceBypass", v)} />
              <Num label="Latitude" value={s.geofenceLat ?? 0} step={0.000001} onChange={(v) => set("geofenceLat", v)} />
              <Num label="Longitude" value={s.geofenceLng ?? 0} step={0.000001} onChange={(v) => set("geofenceLng", v)} />
            </div>
            <button onClick={() => navigator.geolocation.getCurrentPosition(
              (p) => { setS((x) => ({ ...x, geofenceLat: +p.coords.latitude.toFixed(6), geofenceLng: +p.coords.longitude.toFixed(6) })); say(true, `Location set (±${Math.round(p.coords.accuracy)} m). Save to apply.`); },
              () => say(false, "Couldn't get your location. Allow location access and try again."),
              { enableHighAccuracy: true, timeout: 20_000 },
            )} className="mt-3 rounded-xl border border-line px-4 py-2 text-sm font-semibold">📍 Use my current location (stand inside the restaurant)</button>
            <label className="mt-4 block text-sm">
              Allowed radius: <strong>{s.geofenceRadiusM} m</strong> <span className="text-muted">(50-150 m suits most restaurants)</span>
              <input type="range" min={20} max={500} step={10} value={s.geofenceRadiusM} onChange={(e) => set("geofenceRadiusM", Number(e.target.value))} className="mt-2 w-full accent-[var(--brand)]" />
            </label>
            {s.geofenceLat !== null && s.geofenceLng !== null && (
              <a className="mt-2 inline-block text-sm text-brand underline" target="_blank" rel="noopener noreferrer"
                href={`https://www.google.com/maps?q=${s.geofenceLat},${s.geofenceLng}`}>Check this point on Google Maps ↗</a>
            )}
          </Section>
        )}

        {tab === "payments" && <PaymentsPanel s={s} set={set} say={say} />}

        {tab === "menu" && (overview ? <MenuEditor menu={overview.menu} onChanged={loadOverview} say={say} /> : <p className="text-muted">Loading menu…</p>)}

        {tab === "insights" && (overview ? <Insights o={overview} /> : <p className="text-muted">Loading…</p>)}
      </main>

      {["features", "branding", "loyalty", "location", "payments"].includes(tab) && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 p-3 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center gap-3">
            <p className="flex-1 text-sm text-muted">{dirty ? "You have unsaved changes" : "All changes saved"}</p>
            {dirty && <button onClick={() => setS(saved)} className="rounded-xl px-4 py-2.5 text-sm text-muted">Undo</button>}
            <button onClick={save} disabled={!dirty || busy} className="rounded-xl bg-brand px-6 py-2.5 font-semibold text-brand-ink disabled:opacity-40">{busy ? "Saving…" : "Save changes"}</button>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className={`fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2.5 text-sm font-medium shadow-xl ${toast.ok ? "bg-ink text-bg" : "bg-red-600 text-white"}`}>{toast.text}</div>
      )}
    </div>
  );
}

/* ───────────────────────── small form pieces ───────────────────────── */

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-line bg-surface p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-3 rounded-2xl border border-line p-3 ${disabled ? "opacity-50" : "cursor-pointer"}`}>
      <span className="flex-1"><span className="block font-medium">{label}</span>{hint && <span className="text-xs text-muted">{hint}</span>}</span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative h-7 w-12 shrink-0 rounded-full bg-zinc-300 transition peer-checked:bg-emerald-500 peer-focus-visible:ring-2 peer-focus-visible:ring-brand after:absolute after:left-1 after:top-1 after:size-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5 dark:bg-zinc-600" />
    </label>
  );
}
function Text({ label, value, onChange, placeholder }: { label: string; value: string | null; onChange: (v: string | null) => void; placeholder?: string }) {
  return <label className="block text-sm text-muted">{label}<input className={field} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value || null)} /></label>;
}
function Num({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  return <label className="block text-sm text-muted">{label}<input type="number" className={field} value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} /></label>;
}
function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-3 text-sm text-muted">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="size-11 cursor-pointer rounded-xl border border-line bg-transparent" />
      <span>{label}<span className="block font-mono text-ink">{value}</span></span>
    </label>
  );
}

/* ───────────────────────── menu editor ───────────────────────── */

type Draft = Omit<MenuItem, "id" | "isCombo" | "upsellTags" | "comboComponents"> & { id?: string };

function MenuEditor({ menu, onChanged, say }: { menu: Menu; onChanged: () => Promise<void>; say: (ok: boolean, t: string) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newCat, setNewCat] = useState("");
  const [busy, setBusy] = useState(false);

  const call = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      await onChanged();
      say(true, ok);
      return true;
    } catch (e) {
      say(false, (e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const blank = (categoryId: string): Draft => ({
    categoryId, stationId: menu.stations[0]?.id ?? "", name: "", nameUr: null, description: "", imageUrl: null, price: 0,
    portion: null, serves: 1, spice: "none", allergens: [], dietaryTags: [], prepMinutes: 10, isAvailable: true,
  });
  const body = (d: Draft) => {
    const rest: Partial<Draft> = { ...d };
    delete rest.id;
    return rest;
  };

  return (
    <div className="space-y-5">
      <form onSubmit={(e) => { e.preventDefault(); void call(() => api("/api/owner/categories", { body: { name: newCat } }), "Category added").then((ok) => ok && setNewCat("")); }}
        className="flex gap-2">
        <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="New category, e.g. Breakfast" className={`${field} mt-0`} />
        <button disabled={busy || !newCat.trim()} className="shrink-0 rounded-xl bg-ink px-4 font-semibold text-bg disabled:opacity-40">Add category</button>
      </form>

      {menu.categories.map((c) => {
        const items = menu.items.filter((m) => m.categoryId === c.id);
        return (
          <section key={c.id} className="rounded-3xl border border-line bg-surface p-4">
            <header className="flex items-center gap-2">
              <h3 className="flex-1 text-lg font-semibold">{c.name} <span className="text-sm font-normal text-muted">({items.length})</span></h3>
              <button onClick={() => { const n = prompt("Rename category", c.name); if (n?.trim()) void call(() => api(`/api/owner/categories/${c.id}`, { method: "PUT", body: { name: n.trim(), nameUr: c.nameUr, sortOrder: c.sortOrder } }), "Renamed"); }} className="text-sm text-muted underline">Rename</button>
              <button onClick={() => { if (confirm(`Delete category "${c.name}"?`)) void call(() => api(`/api/owner/categories/${c.id}`, { method: "DELETE" }), "Category deleted"); }} className="text-sm text-red-600 underline">Delete</button>
              <button onClick={() => setDraft(blank(c.id))} className="rounded-xl bg-brand px-3 py-1.5 text-sm font-semibold text-brand-ink">+ Dish</button>
            </header>
            <ul className="mt-2 divide-y divide-line">
              {items.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2.5">
                  <DishArt name={m.name} imageUrl={m.imageUrl} className="size-12 shrink-0 rounded-xl" size="text-2xl" />
                  <div className="min-w-0 flex-1">
                    <p className={`truncate font-medium ${m.isAvailable ? "" : "text-muted line-through"}`}>{m.name}</p>
                    <p className="text-xs text-muted">{formatMoney(m.price)} · {SPICE_LABEL[m.spice]}{m.allergens.length ? ` · ${m.allergens.join(", ")}` : ""}</p>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    <input type="checkbox" checked={m.isAvailable} disabled={busy}
                      onChange={(e) => void call(() => api(`/api/owner/items/${m.id}`, { method: "PUT", body: body({ ...m, isAvailable: e.target.checked }) }), e.target.checked ? "Back on the menu" : "Marked sold out")} />
                    Available
                  </label>
                  <button onClick={() => setDraft({ ...m })} className="rounded-lg border border-line px-3 py-1 text-sm">Edit</button>
                </li>
              ))}
              {items.length === 0 && <li className="py-3 text-sm text-muted">No dishes yet.</li>}
            </ul>
          </section>
        );
      })}

      <Sheet open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? "Edit dish" : "New dish"}
        footer={draft && (
          <div className="flex gap-2">
            {draft.id && <button disabled={busy} onClick={() => { if (confirm(`Delete ${draft.name}?`)) void call(() => api(`/api/owner/items/${draft.id}`, { method: "DELETE" }), "Dish deleted").then((ok) => ok && setDraft(null)); }}
              className="rounded-xl border border-red-300 px-4 py-3 font-semibold text-red-600">Delete</button>}
            <button disabled={busy} onClick={() => void call(() => draft.id
              ? api(`/api/owner/items/${draft.id}`, { method: "PUT", body: body(draft) })
              : api("/api/owner/items", { body: body(draft) }), "Dish saved").then((ok) => ok && setDraft(null))}
              className="flex-1 rounded-xl bg-brand py-3 font-semibold text-brand-ink disabled:opacity-50">{busy ? "Saving…" : "Save dish"}</button>
          </div>
        )}>
        {draft && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <DishArt name={draft.name || "dish"} imageUrl={draft.imageUrl} className="size-20 shrink-0 rounded-2xl" />
              <label className="cursor-pointer rounded-xl border border-line px-3 py-2 text-sm font-semibold">Upload photo
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) try { setDraft({ ...draft, imageUrl: await imageToDataUrl(f, 640) }); } catch (err) { say(false, (err as Error).message); }
                }} />
              </label>
              {draft.imageUrl && <button onClick={() => setDraft({ ...draft, imageUrl: null })} className="text-sm text-muted underline">Remove</button>}
            </div>
            <label className="block text-sm text-muted">Name<input className={field} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label className="block text-sm text-muted">Name in Urdu (optional)<input className={field} dir="rtl" value={draft.nameUr ?? ""} onChange={(e) => setDraft({ ...draft, nameUr: e.target.value || null })} /></label>
            <label className="block text-sm text-muted">Description<textarea rows={2} className={field} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-muted">Price (Rs)<input type="number" min={0} className={field} value={draft.price} onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })} /></label>
              <label className="block text-sm text-muted">Portion<input className={field} placeholder="e.g. Half kg" value={draft.portion ?? ""} onChange={(e) => setDraft({ ...draft, portion: e.target.value || null })} /></label>
              <label className="block text-sm text-muted">Category
                <select className={field} value={draft.categoryId} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}>
                  {menu.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="block text-sm text-muted">Kitchen station
                <select className={field} value={draft.stationId} onChange={(e) => setDraft({ ...draft, stationId: e.target.value })}>
                  {menu.stations.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                </select>
              </label>
              <label className="block text-sm text-muted">Spice
                <select className={field} value={draft.spice} onChange={(e) => setDraft({ ...draft, spice: e.target.value as Draft["spice"] })}>
                  {SPICE_LEVELS.map((sp) => <option key={sp} value={sp}>{SPICE_LABEL[sp]}</option>)}
                </select>
              </label>
              <label className="block text-sm text-muted">Prep time (min)<input type="number" min={1} max={180} className={field} value={draft.prepMinutes} onChange={(e) => setDraft({ ...draft, prepMinutes: Number(e.target.value) })} /></label>
            </div>
            <Chips label="Allergens" all={ALLERGENS} labels={ALLERGEN_LABEL} value={draft.allergens} onChange={(v) => setDraft({ ...draft, allergens: v })} />
            <Chips label="Diet" all={DIETARY_TAGS} labels={Object.fromEntries(DIETARY_TAGS.map((t) => [t, TAG_LABEL[t].label]))} value={draft.dietaryTags} onChange={(v) => setDraft({ ...draft, dietaryTags: v })} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.isAvailable} onChange={(e) => setDraft({ ...draft, isAvailable: e.target.checked })} /> Available today</label>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Chips<T extends string>({ label, all, labels, value, onChange }: { label: string; all: readonly T[]; labels: Record<string, string>; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {all.map((a) => {
          const on = value.includes(a);
          return <button type="button" key={a} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== a) : [...value, a])}
            className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-brand bg-brand text-brand-ink" : "border-line"}`}>{labels[a]}</button>;
        })}
      </div>
    </div>
  );
}

/* ───────────────────────── insights ───────────────────────── */

function Insights({ o }: { o: Overview }) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const copy = (t: string) => void navigator.clipboard?.writeText(t);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {([["Loyalty members", o.stats.loyaltyMembers], ["Visits stamped (30 days)", o.stats.visitsLast30d], ["Rewards redeemed", o.stats.rewardsRedeemed],
          ["NFC taps", o.stats.scansNfc], ["QR scans", o.stats.scansQr], ["Feedback messages", o.stats.feedbackCount]] as const).map(([l, v]) => (
          <div key={l} className="rounded-2xl border border-line bg-surface p-4"><p className="text-xs text-muted">{l}</p><p className="text-2xl font-bold tabular-nums">{v}</p></div>
        ))}
      </div>
      <Section title="Recent feedback" hint="Anonymous. Only you can see this.">
        {o.feedback.length === 0 ? <p className="text-sm text-muted">No feedback yet.</p> : (
          <ul className="space-y-2">{o.feedback.map((f) => (
            <li key={f.id} className="rounded-2xl border border-line p-3 text-sm">
              <p className="text-xs text-muted">{f.rating ? "⭐".repeat(f.rating) : "No rating"} · {f.category} · {f.tableNumber ? `table ${f.tableNumber} · ` : ""}{new Date(f.createdAt).toLocaleString()}</p>
              <p className="mt-1">{f.message}</p>
            </li>))}</ul>
        )}
      </Section>
      <Section title="Loyalty members">
        {o.members.length === 0 ? <p className="text-sm text-muted">No members yet. Turn on the loyalty card in Features.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr><th className="py-1">Name</th><th>Phone</th><th>Visits</th><th>Stamps</th><th>Points</th><th>Redeemed</th><th>Last visit</th></tr></thead>
            <tbody>{o.members.map((m) => (
              <tr key={m.id} className="border-t border-line"><td className="py-1.5">{m.name}</td><td>{m.phone}</td><td>{m.visits}</td><td>{m.stamps}</td><td>{m.points}</td><td>{m.rewardsRedeemed}</td><td>{m.lastStampAt ? new Date(m.lastStampAt).toLocaleDateString() : "–"}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Section>
      <Section title="Table links for QR stickers and NFC tags" hint="Write the NFC link onto each table's NFC tag and print the QR link as a QR code. The ending tells you which one guests used.">
        <ul className="space-y-2 text-sm">{o.tables.map((t) => {
          const base = `${origin}/table/${t.number}?k=${t.qrToken}`;
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-line p-2">
              <span className="w-20 font-semibold">Table {t.number}</span>
              <button onClick={() => copy(`${base}&source=qr`)} className="rounded-lg bg-surface-2 px-2 py-1 text-xs">Copy QR link</button>
              <button onClick={() => copy(`${base}&source=nfc`)} className="rounded-lg bg-surface-2 px-2 py-1 text-xs">Copy NFC link</button>
              <span className="truncate font-mono text-xs text-muted">{base}&amp;source=…</span>
            </li>
          );
        })}</ul>
      </Section>
    </div>
  );
}
