"use client";

import { useCallback, useEffect, useState } from "react";
import { formatMoney } from "@/lib/domain/pricing";
import { OUTSIDE_MESSAGE } from "@/lib/domain/geo";
import type { Bill, PaymentMethod, PaymentStatus } from "@/lib/payments/types";
import { PAYMENT_METHOD_LABEL } from "@/lib/payments/types";
import type { CheckoutAction } from "@/lib/payments/gateways/types";
import { api } from "@/components/ui/api";
import { Sheet } from "@/components/ui/sheet";

interface PayState {
  bill: Bill;
  methods: PaymentMethod[];
  counter: boolean;
  payment: { ref: string; status: PaymentStatus; amount: number; method: string; reason: string | null } | null;
}

const ICON: Record<PaymentMethod, string> = { jazzcash_wallet: "🟥", easypaisa_wallet: "🟩", card: "💳" };

/** Hands the browser to the gateway: a hidden auto-submitted form, or a plain redirect. */
function go(action: CheckoutAction) {
  if (action.kind === "redirect") {
    window.location.assign(action.url);
    return;
  }
  const form = document.createElement("form");
  form.method = "POST";
  form.action = action.url;
  for (const [k, v] of Object.entries(action.fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = k;
    input.value = v;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

/** "Pay bill": the whole table's approved, unpaid orders, online or at the counter. */
export function PaySheet({ open, onClose, tableNumber, token, location, blocked, returnedRef, refreshKey, onCounter }: {
  open: boolean;
  onClose: () => void;
  tableNumber: number;
  token: string;
  location: string | null;
  blocked: boolean;
  /** Set when the guest has just come back from the gateway (?pay=ref). */
  returnedRef: string | null;
  /** Changes when the server pings this table, so the bill refreshes live. */
  refreshKey: unknown;
  onCounter: () => void;
}) {
  const [state, setState] = useState<PayState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<PaymentMethod | "counter" | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await api<PayState>(`/api/table/${tableNumber}/pay${returnedRef ? `?ref=${returnedRef}` : ""}`, { token }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [tableNumber, token, returnedRef]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api<PayState>(`/api/table/${tableNumber}/pay${returnedRef ? `?ref=${returnedRef}` : ""}`, { token })
      .then((s) => alive && setState(s))
      .catch((e: Error) => alive && setError(e.message));
    return () => { alive = false; };
  }, [open, tableNumber, token, returnedRef, refreshKey]);

  // Waiting for the gateway's confirmation: check every 4 s.
  const waiting = state?.payment?.status === "pending";
  useEffect(() => {
    if (!open || !waiting) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [open, waiting, load]);

  const pay = async (method: PaymentMethod) => {
    setBusy(method);
    setError(null);
    try {
      const res = await api<{ action: CheckoutAction }>(`/api/table/${tableNumber}/pay`, { token, location, body: { method } });
      go(res.action);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const counter = async () => {
    setBusy("counter");
    setError(null);
    try {
      await api(`/api/table/${tableNumber}/pay/counter`, { token, method: "POST" });
      onCounter();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const p = state?.payment;
  const bill = state?.bill;
  return (
    <Sheet open={open} onClose={onClose} title="Pay bill">
      <div className="space-y-4">
        {p && (
          <div role="status" className={`rounded-2xl p-4 text-center ${
            p.status === "paid" ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
              : p.status === "pending" ? "bg-surface-2" : "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100"}`}>
            <p className="text-3xl" aria-hidden>{p.status === "paid" ? "✅" : p.status === "pending" ? "⏳" : "⚠️"}</p>
            <p className="mt-1 font-semibold">
              {p.status === "paid" ? `Paid ${formatMoney(p.amount)}. Shukriya!`
                : p.status === "pending" ? "Confirming your payment with the bank…"
                : p.status === "expired" ? "That payment timed out." : p.reason ?? "The payment didn't go through."}
            </p>
            <p className="text-xs opacity-70">Ref {p.ref}</p>
          </div>
        )}

        {!state && !error && <p className="text-muted">Loading your bill…</p>}

        {bill && (
          <div className="rounded-2xl border border-line p-4">
            {bill.dueOrders.length > 0 ? (
              <>
                {bill.dueOrders.map((o) => (
                  <div key={o.id} className="flex justify-between text-sm"><span>Order #{o.orderNumber}</span><span className="tabular-nums">{formatMoney(o.total)}</span></div>
                ))}
                <div className="mt-2 flex justify-between border-t border-line pt-2 text-lg font-bold">
                  <span>To pay</span><span className="tabular-nums">{formatMoney(bill.due)}</span>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted">{bill.paid > 0 ? "Everything is paid. Enjoy!" : "Nothing to pay yet."}</p>
            )}
            {bill.awaitingApproval > 0 && (
              <p className="mt-2 text-xs text-muted">{bill.awaitingApproval} order{bill.awaitingApproval > 1 ? "s" : ""} waiting for staff to confirm will be added once confirmed.</p>
            )}
            {bill.paid > 0 && bill.dueOrders.length > 0 && <p className="mt-2 text-xs text-muted">Already paid: {formatMoney(bill.paid)}</p>}
          </div>
        )}

        {bill && bill.due > 0 && state && p?.status !== "pending" && (
          <div className="space-y-2">
            {state.methods.length > 0 && <p className="text-sm font-semibold">Pay now</p>}
            {state.methods.map((m) => (
              <button key={m} disabled={!!busy || blocked} onClick={() => void pay(m)}
                className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left font-semibold transition active:scale-[.99] disabled:opacity-50">
                <span className="text-xl" aria-hidden>{ICON[m]}</span>
                <span className="flex-1">{PAYMENT_METHOD_LABEL[m].label}<span className="block text-xs font-normal text-muted">{PAYMENT_METHOD_LABEL[m].hint}</span></span>
                <span className="text-sm">{busy === m ? "Opening…" : "›"}</span>
              </button>
            ))}
            {state.counter && (
              <button disabled={!!busy} onClick={() => void counter()}
                className="w-full rounded-2xl bg-surface-2 px-4 py-3 font-semibold disabled:opacity-50">
                {busy === "counter" ? "Telling the staff…" : "🧾 Pay at counter (cash or card machine)"}
              </button>
            )}
            {blocked && state.methods.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-300">{OUTSIDE_MESSAGE}</p>}
            {state.methods.length === 0 && !state.counter && <p className="text-sm text-muted">Please ask a member of staff for the bill.</p>}
          </div>
        )}

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <p className="text-center text-xs text-muted">You&apos;re sent to the JazzCash or Easypaisa page to pay. Mezbaan never sees your card or PIN.</p>
      </div>
    </Sheet>
  );
}
