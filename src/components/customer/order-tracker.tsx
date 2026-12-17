"use client";

import { formatMoney } from "@/lib/domain/pricing";
import { ORDER_STATUS_LABEL } from "@/lib/domain/status";
import type { ItemStatus, Order, OrderStatus } from "@/lib/domain/types";
import { useNow } from "@/components/ui/use-now";

const STEPS: { key: OrderStatus; label: string; icon: string }[] = [
  { key: "awaiting_approval", label: "Placed", icon: "📝" },
  { key: "sent_to_kitchen", label: "Confirmed", icon: "✅" },
  { key: "cooking", label: "Cooking", icon: "🔥" },
  { key: "ready", label: "Ready", icon: "🛎️" },
  { key: "served", label: "Served", icon: "😋" },
];
const STEP_INDEX: Partial<Record<OrderStatus, number>> = {
  awaiting_approval: 0, sent_to_kitchen: 1, cooking: 2, ready: 3, served: 4, paid: 4,
};

const ITEM_CHIP: Record<ItemStatus, string> = {
  pending: "bg-surface-2 text-muted",
  cooking: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200",
  ready: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  served: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
  cancelled: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200",
};
const ITEM_LABEL: Record<ItemStatus, string> = {
  pending: "Queued", cooking: "Cooking", ready: "Ready", served: "Served", cancelled: "Cancelled",
};

export function OrderTracker({ orders, serverTime, onBrowse }: { orders: Order[]; serverTime: string; onBrowse: () => void }) {
  const now = useNow(1000, serverTime);
  const live = orders.filter((o) => o.status !== "cancelled");
  const bill = live.reduce((s, o) => s + o.total, 0);

  if (orders.length === 0) {
    return (
      <div className="py-20 text-center">
        <p className="text-5xl">🧾</p>
        <p className="mt-3 font-medium">No orders yet</p>
        <p className="mt-1 text-sm text-muted">Your orders and their live status will show up here.</p>
        <button onClick={onBrowse} className="mt-5 rounded-full bg-brand px-5 py-2.5 font-semibold text-brand-ink">Browse the menu</button>
      </div>
    );
  }

  return (
    <div className="space-y-4 pt-4">
      {[...orders].reverse().map((o) => {
        const step = STEP_INDEX[o.status] ?? 0;
        const etaMin = o.etaAt ? Math.ceil((new Date(o.etaAt).getTime() - now) / 60_000) : null;
        return (
          <article key={o.id} className="animate-pop rounded-3xl border border-line bg-surface p-4 shadow-sm">
            <header className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-muted">Order #{o.orderNumber} · {new Date(o.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
                <h3 className="text-lg font-semibold" aria-live="polite">{ORDER_STATUS_LABEL[o.status]}</h3>
              </div>
              {o.status !== "cancelled" && etaMin !== null && step < 3 && (
                <div className="rounded-2xl bg-surface-2 px-3 py-1.5 text-right">
                  <p className="text-[10px] uppercase tracking-wide text-muted">Ready in</p>
                  <p className="font-semibold tabular-nums">{etaMin > 0 ? `~${etaMin} min` : "any moment"}</p>
                </div>
              )}
            </header>

            {o.status === "cancelled" ? (
              <p className="mt-3 rounded-2xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">
                This order was cancelled by staff. Please call a waiter if you weren&apos;t expecting this.
              </p>
            ) : (
              <ol className="mt-4 grid grid-cols-5 gap-1" aria-label="Order progress">
                {STEPS.map((s, i) => (
                  <li key={s.key} className="flex flex-col items-center gap-1 text-center">
                    <span
                      className={`grid size-9 place-items-center rounded-full text-base transition ${
                        i < step ? "bg-brand/15" : i === step ? "animate-pulse-ring bg-brand text-brand-ink" : "bg-surface-2 grayscale"
                      }`}
                      aria-current={i === step ? "step" : undefined}
                    >
                      {s.icon}
                    </span>
                    <span className={`text-[11px] ${i <= step ? "font-semibold" : "text-muted"}`}>{s.label}</span>
                  </li>
                ))}
              </ol>
            )}

            <ul className="mt-4 space-y-2 text-sm">
              {o.items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    <span className="font-medium tabular-nums">{i.quantity}×</span> {i.name}
                    {i.notes && <span className="text-muted"> · “{i.notes}”</span>}
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${ITEM_CHIP[i.status]}`}>{ITEM_LABEL[i.status]}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex justify-between border-t border-line pt-3 text-sm">
              <span className="text-muted">Order total (incl. GST)</span>
              <span className="font-semibold tabular-nums">
                {o.paymentStatus === "paid" && <span className="mr-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100">Paid ✓</span>}
                {formatMoney(o.total)}
              </span>
            </p>
          </article>
        );
      })}
      <div className="flex items-center justify-between rounded-3xl bg-surface-2 px-4 py-3">
        <span className="text-sm text-muted">Table bill so far</span>
        <span className="text-lg font-bold tabular-nums">{formatMoney(bill)}</span>
      </div>
    </div>
  );
}
