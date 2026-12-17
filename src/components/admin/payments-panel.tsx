"use client";

import { useCallback, useEffect, useState } from "react";
import { formatMoney } from "@/lib/domain/pricing";
import type { RestaurantSettings } from "@/lib/domain/settings";
import {
  GATEWAYS, PAYMENT_METHODS, PAYMENT_METHOD_LABEL, gatewayFor, type Gateway, type GatewayMode, type PaymentAccountSummary,
} from "@/lib/payments/types";
import { api } from "@/components/ui/api";

interface PaymentRow {
  ref: string; status: string; amount: number; method: string; gateway: string; mode: string;
  createdAt: string; paidAt: string | null; failureReason: string | null; gatewayTxnId: string | null;
}
interface PaymentsInfo {
  accounts: PaymentAccountSummary[];
  payments: PaymentRow[];
  urls: Record<"jazzcashReturn" | "jazzcashIpn" | "easypaisaReturn" | "easypaisaIpn" | "recheck", string>;
  demo: boolean;
}

const GATEWAY_LABEL: Record<Gateway, string> = { jazzcash: "JazzCash", easypaisa: "Easypaisa" };
const FIELDS: Record<Gateway, { key: string; label: string; secret?: boolean; hint?: string }[]> = {
  jazzcash: [
    { key: "merchantId", label: "Merchant ID" },
    { key: "password", label: "Password", secret: true },
    { key: "integritySalt", label: "Integrity Salt", secret: true },
  ],
  easypaisa: [
    { key: "storeId", label: "Store ID" },
    { key: "hashKey", label: "Hash Key (16 characters)", secret: true },
    { key: "accountNum", label: "Merchant account number" },
    { key: "username", label: "API username", hint: "For the transaction inquiry API" },
    { key: "password", label: "API password", secret: true },
  ],
};
const field = "mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:ring-2 focus:ring-brand/40";
const STATUS_CHIP: Record<string, string> = {
  paid: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100",
  pending: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-800", cancelled: "bg-zinc-200 text-zinc-700", expired: "bg-zinc-200 text-zinc-700",
};

/** Owner panel → Payments: counter vs online, which methods, and each gateway's own merchant keys. */
export function PaymentsPanel({ s, set, say }: {
  s: RestaurantSettings;
  set: <K extends keyof RestaurantSettings>(k: K, v: RestaurantSettings[K]) => void;
  say: (ok: boolean, text: string) => void;
}) {
  const [info, setInfo] = useState<PaymentsInfo | null>(null);
  const load = useCallback(async () => {
    try {
      setInfo(await api<PaymentsInfo>("/api/owner/payments"));
    } catch (e) {
      say(false, (e as Error).message);
    }
  }, [say]);
  useEffect(() => {
    let alive = true;
    api<PaymentsInfo>("/api/owner/payments").then((i) => alive && setInfo(i)).catch((e: Error) => say(false, e.message));
    return () => { alive = false; };
  }, [say]);

  const connected = new Set(info?.accounts.map((a) => a.gateway) ?? []);
  const ready = (g: Gateway) => connected.has(g) || !!info?.demo;
  const toggleMethod = (m: (typeof PAYMENT_METHODS)[number], on: boolean) =>
    set("paymentMethods", on ? [...new Set([...s.paymentMethods, m])] : s.paymentMethods.filter((x) => x !== m));

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-line bg-surface p-5">
        <h2 className="text-lg font-semibold">How guests pay</h2>
        <p className="mt-0.5 text-sm text-muted">Save with the button at the bottom. Guests see the change right away.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Check label="Online payment from the table" hint="JazzCash, Easypaisa and cards on the guest's phone"
            checked={s.features.onlinePayments} onChange={(v) => set("features", { ...s.features, onlinePayments: v })} />
          <Check label="Pay at counter" hint="Guest asks for the bill; staff collect cash or card"
            checked={s.payAtCounter} onChange={(v) => set("payAtCounter", v)} />
        </div>
        {!s.features.onlinePayments && !s.payAtCounter && (
          <p className="mt-3 text-sm text-red-600">Turn on at least one, or guests can only pay by asking a waiter.</p>
        )}
        {s.features.onlinePayments && (
          <div className="mt-5">
            <p className="text-sm font-semibold">Online methods</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {PAYMENT_METHODS.map((m) => {
                const g = gatewayFor(m, s.cardGateway);
                return (
                  <Check key={m} label={PAYMENT_METHOD_LABEL[m].label}
                    hint={ready(g) ? `via ${GATEWAY_LABEL[g]}` : `Connect ${GATEWAY_LABEL[g]} below first`}
                    checked={s.paymentMethods.includes(m)} onChange={(v) => toggleMethod(m, v)} />
                );
              })}
            </div>
            <label className="mt-3 block text-sm text-muted">Cards go through
              <select className={field} value={s.cardGateway} onChange={(e) => set("cardGateway", e.target.value as Gateway)}>
                {GATEWAYS.map((g) => <option key={g} value={g}>{GATEWAY_LABEL[g]}</option>)}
              </select>
            </label>
          </div>
        )}
      </section>

      {GATEWAYS.map((g) => (
        <GatewayForm key={g} gateway={g} account={info?.accounts.find((a) => a.gateway === g) ?? null} urls={info?.urls ?? null}
          onSaved={load} say={say} />
      ))}

      {info?.demo && (
        <p className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          Demo mode: without keys, guests see a built-in test payment page so you can try the flow. No money moves.
        </p>
      )}

      <section className="rounded-3xl border border-line bg-surface p-5">
        <h2 className="text-lg font-semibold">Recent online payments</h2>
        {!info ? <p className="mt-3 text-muted">Loading…</p> : info.payments.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No payments yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr><th className="py-1.5">When</th><th>Ref</th><th>Method</th><th>Amount</th><th>Status</th></tr>
              </thead>
              <tbody>
                {info.payments.map((p) => (
                  <tr key={p.ref} className="border-t border-line align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">{new Date(p.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="pr-3 font-mono text-xs">{p.ref}{p.gatewayTxnId && <span className="block text-muted">{p.gatewayTxnId}</span>}</td>
                    <td className="pr-3">{p.method in PAYMENT_METHOD_LABEL ? PAYMENT_METHOD_LABEL[p.method as keyof typeof PAYMENT_METHOD_LABEL].label : p.method}<span className="block text-xs text-muted">{p.gateway} · {p.mode}</span></td>
                    <td className="pr-3 tabular-nums">{formatMoney(p.amount)}</td>
                    <td><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[p.status] ?? ""}`}>{p.status}</span>
                      {p.failureReason && <span className="block max-w-56 text-xs text-muted">{p.failureReason}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function GatewayForm({ gateway, account, urls, onSaved, say }: {
  gateway: Gateway;
  account: PaymentAccountSummary | null;
  urls: PaymentsInfo["urls"] | null;
  onSaved: () => Promise<void>;
  say: (ok: boolean, text: string) => void;
}) {
  const [mode, setMode] = useState<GatewayMode>(account?.mode ?? "sandbox");
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const label = GATEWAY_LABEL[gateway];

  const save = async () => {
    setBusy(true);
    try {
      await api("/api/owner/payments", { method: "PUT", body: { gateway, mode, credentials: values } });
      setValues({});
      await onSaved();
      say(true, `${label} keys saved (${mode}).`);
    } catch (e) {
      say(false, (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!confirm(`Disconnect ${label}? Guests won't be able to pay with it.`)) return;
    setBusy(true);
    try {
      await api(`/api/owner/payments?gateway=${gateway}`, { method: "DELETE" });
      await onSaved();
      say(true, `${label} disconnected.`);
    } catch (e) {
      say(false, (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const returnUrl = urls && (gateway === "jazzcash" ? urls.jazzcashReturn : urls.easypaisaReturn);
  const ipnUrl = urls && (gateway === "jazzcash" ? urls.jazzcashIpn : urls.easypaisaIpn);

  return (
    <section className="rounded-3xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{label} merchant account</h2>
        {account ? (
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100">
            Connected · {account.mode} · {account.idHint}
          </span>
        ) : <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs text-muted">Not connected</span>}
      </div>
      <p className="mt-0.5 text-sm text-muted">
        Use the keys from your own {label} merchant portal. Secrets are encrypted and never shown again; leave a field blank to keep it.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm text-muted">Environment
          <select className={field} value={mode} onChange={(e) => setMode(e.target.value as GatewayMode)}>
            <option value="sandbox">Sandbox (testing)</option>
            <option value="live">Live (real money)</option>
          </select>
        </label>
        {FIELDS[gateway].map((f) => (
          <label key={f.key} className="block text-sm text-muted">{f.label}
            <input className={field} type={f.secret ? "password" : "text"} autoComplete="off"
              placeholder={account ? (f.secret ? "•••••• saved" : "saved, type to change") : f.hint ?? ""}
              value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value.trim() }))} />
          </label>
        ))}
      </div>
      {returnUrl && ipnUrl && (
        <div className="mt-4 rounded-2xl bg-surface-2 p-3 text-xs">
          <p className="font-semibold">Paste these in the {label} merchant portal</p>
          <p className="mt-1">Return / post-back URL: <code className="break-all">{returnUrl}</code></p>
          <p>IPN URL: <code className="break-all">{ipnUrl}</code></p>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <button onClick={() => void save()} disabled={busy} className="rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-brand-ink disabled:opacity-40">
          {busy ? "Saving…" : account ? "Update keys" : `Connect ${label}`}
        </button>
        {account && <button onClick={() => void remove()} disabled={busy} className="rounded-xl border border-line px-4 py-2.5 text-sm">Disconnect</button>}
      </div>
    </section>
  );
}

function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-line p-3">
      <span className="flex-1"><span className="block font-medium">{label}</span>{hint && <span className="text-xs text-muted">{hint}</span>}</span>
      <input type="checkbox" className="size-5 accent-[var(--brand)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
