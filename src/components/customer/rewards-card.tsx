"use client";

import QRCode from "qrcode";
import { useEffect, useState, useSyncExternalStore } from "react";
import { rewardProgress } from "@/lib/domain/loyalty";
import { DEFAULT_SETTINGS, type PublicHub } from "@/lib/domain/settings";
import type { PublicMember } from "@/app/api/table/[number]/loyalty/public-member";
import { api } from "@/components/ui/api";

/* The card code lives on the guest's phone; the phone number is the identity on the server. */
const keyOf = (rid: string) => `mezbaan-card-${rid}`;
const subs = new Set<() => void>();
const savedCode = (rid: string) => {
  try {
    return localStorage.getItem(keyOf(rid));
  } catch {
    return null;
  }
};
const setSaved = (rid: string, code: string | null) => {
  try {
    if (code) localStorage.setItem(keyOf(rid), code);
    else localStorage.removeItem(keyOf(rid));
  } catch {}
  subs.forEach((f) => f());
};

export function RewardsCard({ hub, tableNumber, token, canAct, location, hasConfirmedOrder, flash }: {
  hub: PublicHub;
  tableNumber: number;
  token: string;
  canAct: boolean;
  location: string | null;
  hasConfirmedOrder: boolean;
  flash: (msg: string) => void;
}) {
  const rid = hub.restaurantId;
  const code = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => savedCode(rid), () => null);
  const [member, setMember] = useState<PublicMember | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/table/${tableNumber}/loyalty`;

  useEffect(() => {
    if (!code) return;
    let alive = true;
    api<{ member: PublicMember }>(`${base}?code=${encodeURIComponent(code)}`, { token })
      .then((r) => alive && setMember(r.member))
      .catch(() => alive && setSaved(rid, null));
    QRCode.toDataURL(code, { margin: 1, width: 360 }).then((u) => alive && setQr(u));
    return () => {
      alive = false;
    };
  }, [code, base, token, rid]);

  if (!hub.loyalty) return null;
  const settings = { ...DEFAULT_SETTINGS, ...hub.loyalty };

  const signup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ member: PublicMember }>(base, { token, body: { phone, name } });
      setMember(r.member);
      setSaved(rid, r.member.cardCode);
      flash(`Welcome, ${r.member.name}! Your rewards card is ready 🎉`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const stamp = async () => {
    if (!code) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ member: PublicMember }>(`${base}/stamp`, { token, location, body: { code } });
      setMember(r.member);
      flash(settings.loyaltyMode === "points" ? "Points added ⭐" : "Stamp added ⭐");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!code || !member) {
    return (
      <form onSubmit={signup} className="space-y-3">
        <p className="text-sm text-muted">
          {settings.loyaltyMode === "stamps" && `Collect ${settings.stampsRequired} stamps, get ${settings.stampReward}.`}
          {settings.loyaltyMode === "points" && `Earn ${settings.pointsPer100} points per Rs 100. ${settings.pointsRewardAt} points = ${settings.pointsReward}.`}
          {settings.loyaltyMode === "tiers" && `Silver after ${settings.tierSilverVisits} visits (${settings.tierSilverPerk}), Gold after ${settings.tierGoldVisits} (${settings.tierGoldPerk}).`}
          {" "}No app needed.
        </p>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="Mobile number, e.g. 0300 1234567"
          aria-label="Mobile number" className="w-full rounded-2xl border border-line bg-surface px-3 py-3 text-[15px] outline-none focus:ring-2 focus:ring-brand/40" />
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Your name" maxLength={60}
          aria-label="Your name" className="w-full rounded-2xl border border-line bg-surface px-3 py-3 text-[15px] outline-none focus:ring-2 focus:ring-brand/40" />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={busy || !phone || !name} className="w-full rounded-2xl bg-brand py-3 font-semibold text-brand-ink disabled:opacity-50">
          {busy ? "Creating…" : "Get my rewards card"}
        </button>
        <p className="text-xs text-muted">Already a member? Enter the same number to get your card back.</p>
      </form>
    );
  }

  const p = rewardProgress(member, settings);
  const pct = Math.min(100, Math.round((p.current / Math.max(1, p.target)) * 100));
  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-gradient-to-br from-brand to-accent p-4 text-white shadow-lg">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs uppercase tracking-widest opacity-80">{hub.name} rewards</p>
            <p className="text-xl font-bold">{member.name}</p>
            <p className="text-xs opacity-80">{member.phone} · {member.visits} visits</p>
          </div>
          {"tier" in p && <span className="rounded-full bg-white/20 px-2 py-1 text-xs font-bold uppercase">{p.tier}</span>}
        </div>
        {settings.loyaltyMode === "stamps" ? (
          <div className="mt-4 grid grid-cols-6 gap-2" aria-label={`${member.stamps} of ${settings.stampsRequired} stamps`}>
            {Array.from({ length: settings.stampsRequired }, (_, i) => (
              <span key={i} className={`grid aspect-square place-items-center rounded-full border-2 border-white/70 text-lg ${i < member.stamps ? "bg-white text-brand" : ""}`}>
                {i < member.stamps ? "★" : ""}
              </span>
            ))}
          </div>
        ) : (
          <div className="mt-4">
            <div className="h-3 overflow-hidden rounded-full bg-white/25"><div className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} /></div>
            <p className="mt-1 text-sm">{p.current} / {p.target} {settings.loyaltyMode === "points" ? "points" : "visits"}</p>
          </div>
        )}
        <p className="mt-3 text-sm font-semibold">{p.ready ? `🎁 Reward ready: ${p.reward}. Show this card to staff.` : `Next: ${p.reward}`}</p>
      </div>

      <div className="flex items-center gap-4 rounded-3xl border border-line bg-surface p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
        {qr && <img src={qr} alt={`Personal QR code ${member.cardCode}`} className="size-32 rounded-xl bg-white p-1" />}
        <div className="text-sm">
          <p className="font-semibold">Your personal QR</p>
          <p className="text-muted">Staff scan this to add stamps. Works on any visit, no app.</p>
          <p className="mt-1 font-mono text-xs">{member.cardCode}</p>
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{error}</p>}
      <button onClick={stamp} disabled={busy || !canAct || !hasConfirmedOrder}
        className="w-full rounded-2xl border-2 border-brand py-3 font-semibold text-brand disabled:opacity-50">
        {busy ? "Adding…" : settings.loyaltyMode === "points" ? "Add today's points" : "Add today's stamp"}
      </button>
      {!hasConfirmedOrder && <p className="text-center text-xs text-muted">Available once staff confirm your order. Max one per visit.</p>}
      <button onClick={() => { setSaved(rid, null); setMember(null); }} className="w-full text-xs text-muted underline">Not you? Use another number</button>
    </div>
  );
}
