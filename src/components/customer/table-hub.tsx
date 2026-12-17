"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { OUTSIDE_MESSAGE } from "@/lib/domain/geo";
import type { PublicHub } from "@/lib/domain/settings";
import { api } from "@/components/ui/api";
import { Sheet } from "@/components/ui/sheet";
import { RewardsCard } from "./rewards-card";
import type { GeoStatus } from "./use-geofence";

type Panel = "wifi" | "rewards" | "games" | "feedback" | null;

/** Home screen of the table: only the cards the owner switched on (and the platform allows). */
export function TableHub({ hub, tableNumber, token, geo, location, hasConfirmedOrder, activeOrders, onMenu, onOrders, onWaiter, flash, due = 0, onPay }: {
  hub: PublicHub;
  tableNumber: number;
  token: string;
  geo: { allowed: boolean; status: GeoStatus; distanceM?: number; retry: () => void };
  location: string | null;
  hasConfirmedOrder: boolean;
  activeOrders: number;
  onMenu: () => void;
  onOrders: () => void;
  onWaiter: () => void;
  flash: (msg: string) => void;
  /** Phase 3: unpaid amount of approved orders (0 hides the card). */
  due?: number;
  onPay?: () => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const f = hub.features;
  const links = [
    hub.links.instagram && { href: hub.links.instagram, label: "Instagram", icon: "📸" },
    hub.links.youtube && { href: hub.links.youtube, label: "YouTube", icon: "▶️" },
    hub.links.facebook && { href: hub.links.facebook, label: "Facebook", icon: "👍" },
    hub.links.tiktok && { href: hub.links.tiktok, label: "TikTok", icon: "🎵" },
  ].filter(Boolean) as { href: string; label: string; icon: string }[];

  return (
    <div className="space-y-4 pt-4">
      <section className="flex items-center gap-3">
        {hub.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- owner-uploaded logo (data URL or https)
          <img src={hub.logoUrl} alt={`${hub.name} logo`} className="size-14 rounded-2xl bg-surface object-contain p-1 shadow-sm" />
        ) : (
          <span className="grid size-14 place-items-center rounded-2xl bg-brand text-2xl font-black text-brand-ink">{hub.name.slice(0, 1)}</span>
        )}
        <div>
          <p className="text-sm text-muted">Khush aamdeed! Table {tableNumber}</p>
          <h1 className="text-2xl font-black leading-tight tracking-tight">{hub.name}</h1>
          {hub.tagline && <p className="text-sm text-muted">{hub.tagline}</p>}
        </div>
      </section>

      <GeoBanner geo={geo} />

      <div className="grid grid-cols-2 gap-3">
        <Card icon="🍽️" title="Menu & order" sub={activeOrders ? `${activeOrders} order${activeOrders > 1 ? "s" : ""} in progress` : "Browse and order"} onClick={onMenu} wide />
        {activeOrders > 0 && <Card icon="🧾" title="Live tracker" sub="See your food's progress" onClick={onOrders} />}
        {due > 0 && onPay && <Card icon="💳" title="Pay bill" sub={`Rs ${due.toLocaleString("en-PK")} due`} onClick={onPay} />}
        {f.loyalty && hub.loyalty && <Card icon="⭐" title="Rewards card" sub="Stamps & perks" onClick={() => setPanel("rewards")} />}
        {f.wifi && hub.wifi && <Card icon="📶" title="Wi-Fi" sub={hub.wifi.ssid} onClick={() => setPanel("wifi")} />}
        {f.callWaiter && <Card icon="🛎️" title="Call waiter" sub={geo.allowed ? "Water, bill, help" : "Inside only"} onClick={onWaiter} />}
        {f.games && <Card icon="🎮" title="Mini-games" sub="Play while you wait" onClick={() => setPanel("games")} />}
        {f.feedback && <Card icon="💬" title="Feedback" sub="Private, anonymous" onClick={() => setPanel("feedback")} />}
        {f.googleReview && hub.links.googleReview && (
          <Card icon="⭐️" title="Review us on Google" sub="It really helps" href={hub.links.googleReview} />
        )}
      </div>

      {f.social && links.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {links.map((l) => (
            <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-2 text-sm font-medium">
              <span aria-hidden>{l.icon}</span>{l.label}
            </a>
          ))}
        </div>
      )}

      <Sheet open={panel === "wifi"} onClose={() => setPanel(null)} title="Wi-Fi">
        {hub.wifi && <WifiCard ssid={hub.wifi.ssid} password={hub.wifi.password} flash={flash} />}
      </Sheet>
      <Sheet open={panel === "rewards"} onClose={() => setPanel(null)} title="Rewards card">
        <RewardsCard hub={hub} tableNumber={tableNumber} token={token} canAct={geo.allowed} location={location}
          hasConfirmedOrder={hasConfirmedOrder} flash={flash} />
      </Sheet>
      <Sheet open={panel === "games"} onClose={() => setPanel(null)} title="Mini-games">
        <div className="py-6 text-center">
          <p className="text-5xl">🎲</p>
          <p className="mt-3 font-semibold">Table-vs-table trivia is coming soon</p>
          <p className="mt-1 text-sm text-muted">Win free desserts and discounts while your food cooks.</p>
        </div>
      </Sheet>
      <Sheet open={panel === "feedback"} onClose={() => setPanel(null)} title="Anonymous feedback">
        <FeedbackForm tableNumber={tableNumber} token={token} onDone={() => { setPanel(null); flash("Thank you! Sent privately to the owner 🙏"); }} />
      </Sheet>
    </div>
  );
}

function GeoBanner({ geo }: { geo: { allowed: boolean; status: GeoStatus; distanceM?: number; retry: () => void } }) {
  if (geo.status === "off" || geo.status === "inside") return null;
  const text =
    geo.status === "checking" ? "Checking you're at the restaurant…"
    : geo.status === "denied" ? "Allow location access to order, call a waiter or earn points. The menu is still open."
    : geo.status === "unavailable" ? "We couldn't get your location. You can still browse the menu."
    : OUTSIDE_MESSAGE;
  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <span aria-hidden className="text-xl">📍</span>
      <p className="flex-1">{text}{geo.status === "outside" && geo.distanceM ? ` (about ${geo.distanceM} m away)` : ""}</p>
      {geo.status !== "checking" && <button onClick={geo.retry} className="rounded-full bg-amber-900 px-3 py-1 text-xs font-semibold text-amber-50">Retry</button>}
    </div>
  );
}

function Card({ icon, title, sub, onClick, href, wide }: {
  icon: string; title: string; sub: string; onClick?: () => void; href?: string; wide?: boolean;
}) {
  const cls = `flex flex-col gap-1 rounded-3xl border border-line bg-surface p-4 text-left shadow-sm transition active:scale-[0.98] hover:bg-surface-2 ${wide ? "col-span-2 bg-gradient-to-br from-brand to-accent text-white border-transparent" : ""}`;
  const body = (
    <>
      <span className="text-3xl" aria-hidden>{icon}</span>
      <span className="font-semibold">{title}</span>
      <span className={`text-xs ${wide ? "text-white/85" : "text-muted"}`}>{sub}</span>
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{body}</a>
  ) : (
    <button onClick={onClick} className={cls}>{body}</button>
  );
}

function WifiCard({ ssid, password, flash }: { ssid: string; password: string | null; flash: (m: string) => void }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    const esc = (v: string) => v.replace(/([\\;,:"])/g, "\\$1");
    // Standard Wi-Fi QR: most phone cameras offer "Join network" when scanned from another phone.
    QRCode.toDataURL(`WIFI:T:${password ? "WPA" : "nopass"};S:${esc(ssid)};${password ? `P:${esc(password)};` : ""};`, { margin: 1, width: 300 })
      .then(setQr);
  }, [ssid, password]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password ?? "");
      flash("Password copied ✓ Paste it in Wi-Fi settings");
    } catch {
      flash("Couldn't copy. Please type it in.");
    }
  };
  return (
    <div className="space-y-4 text-center">
      <div>
        <p className="text-xs uppercase tracking-wide text-muted">Network</p>
        <p className="text-xl font-bold">{ssid}</p>
      </div>
      {password && (
        <button onClick={copy} className="w-full rounded-2xl bg-brand py-4 text-brand-ink">
          <span className="block text-xs opacity-80">Tap to copy password</span>
          <span className="font-mono text-lg font-bold">{password}</span>
        </button>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
      {qr && <img src={qr} alt="Wi-Fi QR code" className="mx-auto size-44 rounded-xl bg-white p-2" />}
      <p className="text-xs text-muted">Friend on another phone? They can scan this to join.</p>
    </div>
  );
}

function FeedbackForm({ tableNumber, token, onDone }: { tableNumber: number; token: string; onDone: () => void }) {
  const [rating, setRating] = useState<number | null>(null);
  const [category, setCategory] = useState("general");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/table/${tableNumber}/feedback`, { token, body: { rating, category, message } });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} className="space-y-3">
      <p className="text-sm text-muted">Goes straight to the owner. We don&apos;t store your name or number.</p>
      <div className="flex justify-center gap-2" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} role="radio" aria-checked={rating === n} onClick={() => setRating(n)}
            className={`text-3xl transition ${rating !== null && n <= rating ? "" : "opacity-30 grayscale"}`}>⭐</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {["food", "service", "cleanliness", "price", "general"].map((c) => (
          <button type="button" key={c} onClick={() => setCategory(c)} aria-pressed={category === c}
            className={`rounded-full border px-3 py-1.5 text-sm capitalize ${category === c ? "border-brand bg-brand text-brand-ink" : "border-line"}`}>{c}</button>
        ))}
      </div>
      <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={1000} placeholder="What went well? What could be better?"
        aria-label="Your feedback" className="w-full rounded-2xl border border-line bg-surface px-3 py-2 text-[15px] outline-none focus:ring-2 focus:ring-brand/40" />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button disabled={busy || message.trim().length < 3} className="w-full rounded-2xl bg-brand py-3 font-semibold text-brand-ink disabled:opacity-50">
        {busy ? "Sending…" : "Send privately"}
      </button>
    </form>
  );
}
