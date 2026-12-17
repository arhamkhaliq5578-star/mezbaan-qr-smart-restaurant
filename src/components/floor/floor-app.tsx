"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/domain/pricing";
import { CALL_LABEL, ORDER_STATUS_LABEL, TABLE_STATUS_LABEL } from "@/lib/domain/status";
import type { Order, StaffView, TableStatus, WaiterCall } from "@/lib/domain/types";
import { useLiveData } from "@/lib/realtime/use-live-data";
import { api } from "@/components/ui/api";
import { formatElapsed, minutesSince, useNow } from "@/components/ui/use-now";
import { useNewIds, useStaffAlerts } from "@/components/staff/alerts";
import { LoyaltySheet } from "@/components/staff/loyalty-sheet";
import { StaffShell } from "@/components/staff/staff-shell";

const STATUS_STYLE: Record<TableStatus, string> = {
  available: "border-line bg-surface text-muted",
  ordering: "border-sky-400 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100",
  waiting_for_food: "border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100",
  eating: "border-violet-400 bg-violet-50 text-violet-900 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-100",
  needs_help: "border-red-500 bg-red-50 text-red-900 dark:border-red-600 dark:bg-red-950 dark:text-red-100 animate-pulse-ring",
  bill_requested: "border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900 dark:border-fuchsia-600 dark:bg-fuchsia-950 dark:text-fuchsia-100 animate-pulse-ring",
};
const DOT: Record<TableStatus, string> = {
  available: "bg-zinc-300 dark:bg-zinc-600", ordering: "bg-sky-500", waiting_for_food: "bg-amber-500",
  eating: "bg-violet-500", needs_help: "bg-red-500", bill_requested: "bg-fuchsia-500",
};

export function FloorApp({ initial }: { initial: StaffView }) {
  const { data, live, refresh, error } = useLiveData<StaffView>("/api/staff/state", {
    restaurantId: initial.restaurant.id,
    initial,
  });
  const view = data ?? initial;
  const now = useNow(1000, view.serverTime);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const alerts = useStaffAlerts();
  const [loyaltyOpen, setLoyaltyOpen] = useState(false);

  const pending = view.orders.filter((o) => o.status === "awaiting_approval");
  const calls = [...view.calls].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const ready = view.orders.filter((o) => o.status === "ready");

  useNewIds(calls.map((c) => c.id), (ids) => {
    const c = calls.find((x) => x.id === ids[0]);
    if (c) alerts.alert(`Table ${c.tableNumber}: ${CALL_LABEL[c.type].label}`, c.note ?? "Guest pressed Call Waiter", true);
  });
  useNewIds(pending.map((o) => o.id), (ids) => {
    const o = pending.find((x) => x.id === ids[0]);
    if (o) alerts.alert(`New order from table ${o.tableNumber}`, `${o.items.length} items · ${formatMoney(o.total)}`);
  });
  useNewIds(ready.map((o) => o.id), (ids) => {
    const o = ready.find((x) => x.id === ids[0]);
    if (o) alerts.alert(`Order #${o.orderNumber} ready`, `Pick up for table ${o.tableNumber}`);
  });

  const act = async (key: string, url: string, body?: unknown) => {
    setBusy(key);
    setActionError(null);
    try {
      await api(url, { method: "POST", body: body ?? {} });
      await refresh();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const occupied = view.tables.filter((t) => t.status !== "available").length;
  const cols = Math.max(...view.tables.map((t) => t.posX)) + 1;
  const rows = Math.max(...view.tables.map((t) => t.posY)) + 1;
  const table = view.tables.find((t) => t.id === selected) ?? null;

  return (
    <StaffShell
      title="Floor map"
      live={live}
      actions={
        <>
          <button onClick={() => setLoyaltyOpen(true)} className="rounded-full px-3 py-1.5 font-medium text-muted hover:bg-surface-2">⭐ Loyalty</button>
          {!alerts.enabled && (
            <button onClick={alerts.enable} className="rounded-full bg-accent px-3 py-1.5 font-semibold text-white">🔔 Enable alerts</button>
          )}
        </>
      }
    >
      <LoyaltySheet open={loyaltyOpen} onClose={() => setLoyaltyOpen(false)} />
      {(error || actionError) && (
        <p role="alert" className="mx-4 mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">
          {actionError ?? error}
        </p>
      )}
      <div className="grid gap-4 p-4 lg:grid-cols-[1fr_380px]">
        <section aria-label="Tables">
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <Stat label="Occupied" value={`${occupied}/${view.tables.length}`} />
            <Stat label="To approve" value={pending.length} warn={pending.length > 0} />
            <Stat label="Calls" value={calls.length} warn={calls.length > 0} />
            <Stat label="Ready to serve" value={ready.length} warn={ready.length > 0} />
            <ul className="ml-auto flex flex-wrap gap-3 text-xs text-muted">
              {(Object.keys(TABLE_STATUS_LABEL) as TableStatus[]).map((s) => (
                <li key={s} className="flex items-center gap-1.5"><span className={`size-2.5 rounded-full ${DOT[s]}`} />{TABLE_STATUS_LABEL[s]}</li>
              ))}
            </ul>
          </div>

          <div
            className="grid gap-3 rounded-3xl border border-line bg-surface-2/60 p-3"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(120px, auto))` }}
          >
            {view.tables.map((t) => {
              const tCalls = calls.filter((c) => c.tableId === t.id);
              const tPending = pending.filter((o) => o.tableId === t.id).length;
              const tReady = ready.filter((o) => o.tableId === t.id).length;
              const tBill = view.orders.filter((o) => o.tableId === t.id && o.status !== "cancelled");
              const tPay = tBill.some((o) => o.paymentStatus === "pending") ? "pending"
                : tBill.length > 0 && tBill.every((o) => o.paymentStatus === "paid") ? "paid" : null;
              return (
                <button
                  key={t.id}
                  onClick={() => setSelected(t.id)}
                  style={{ gridColumn: t.posX + 1, gridRow: t.posY + 1 }}
                  aria-label={`Table ${t.number}, ${TABLE_STATUS_LABEL[t.status]}`}
                  className={`relative flex flex-col justify-between border-2 p-3 text-left transition hover:-translate-y-0.5 ${
                    t.shape === "round" ? "rounded-[2rem]" : t.shape === "booth" ? "rounded-xl" : "rounded-2xl"
                  } ${STATUS_STYLE[t.status]} ${selected === t.id ? "ring-4 ring-brand/40" : ""}`}
                >
                  <div className="flex items-start justify-between">
                    <span className="text-2xl font-black text-ink">{t.number}</span>
                    <span className="text-xs">{t.seats} seats</span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold">{TABLE_STATUS_LABEL[t.status]}</p>
                    <p className="text-xs opacity-80">{t.zone}{t.sessionOpenedAt ? ` · ${formatElapsed(t.sessionOpenedAt, now)}` : ""}</p>
                  </div>
                  <div className="absolute -right-2 -top-2 flex gap-1">
                    {tCalls.map((c) => (
                      <span key={c.id} title={CALL_LABEL[c.type].label} className="grid size-7 place-items-center rounded-full bg-red-600 text-sm shadow">{CALL_LABEL[c.type].emoji}</span>
                    ))}
                    {tPending > 0 && <span className="grid size-7 place-items-center rounded-full bg-sky-600 text-xs font-bold text-white shadow">{tPending}</span>}
                    {tReady > 0 && <span className="grid size-7 place-items-center rounded-full bg-emerald-600 text-sm shadow">🛎️</span>}
                    {tPay && <span title={tPay === "paid" ? "Paid online" : "Paying online"} className={`grid h-7 place-items-center rounded-full px-2 text-[11px] font-bold text-white shadow ${tPay === "paid" ? "bg-emerald-700" : "bg-amber-500"}`}>{tPay === "paid" ? "💳 Paid" : "💳 …"}</span>}
                  </div>
                </button>
              );
            })}
          </div>

          {table && (
            <TableDetail
              table={table}
              orders={view.orders.filter((o) => o.tableId === table.id)}
              now={now}
              busy={busy}
              onClose={() => setSelected(null)}
              onServe={(itemId) => act(`serve-${itemId}`, `/api/staff/items/${itemId}`, { to: "served" })}
              onClear={() => {
                if (confirm(`Clear table ${table.number}? This closes the sitting and resolves its calls.`)) {
                  void act(`close-${table.id}`, `/api/staff/tables/${table.id}/close`).then(() => setSelected(null));
                }
              }}
            />
          )}
        </section>

        <aside className="space-y-4" aria-label="Live alerts">
          <Panel title="Waiter calls" count={calls.length} empty="No one is waiting. 👌">
            {calls.map((c) => (
              <CallCard key={c.id} call={c} now={now} busy={busy}
                onAck={() => act(`ack-${c.id}`, `/api/staff/calls/${c.id}`, { status: "acknowledged" })}
                onDone={() => act(`done-${c.id}`, `/api/staff/calls/${c.id}`, { status: "resolved" })} />
            ))}
          </Panel>

          <Panel title="Orders to approve" count={pending.length} empty="Nothing waiting for approval.">
            {pending.map((o) => (
              <ApprovalCard key={o.id} order={o} now={now} busy={busy}
                onApprove={() => act(`approve-${o.id}`, `/api/staff/orders/${o.id}/approve`)}
                onReject={() => {
                  if (confirm(`Cancel order #${o.orderNumber} for table ${o.tableNumber}?`)) void act(`reject-${o.id}`, `/api/staff/orders/${o.id}/cancel`);
                }} />
            ))}
          </Panel>

          <Panel title="Ready to serve" count={ready.length} empty="Nothing waiting at the pass.">
            {ready.map((o) => (
              <div key={o.id} className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950">
                <p className="font-semibold">Table {o.tableNumber} · #{o.orderNumber}</p>
                <ul className="mt-1 text-sm">
                  {o.items.filter((i) => i.status === "ready").map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-2 py-0.5">
                      <span>{i.quantity}× {i.name}</span>
                      <button disabled={busy === `serve-${i.id}`} onClick={() => act(`serve-${i.id}`, `/api/staff/items/${i.id}`, { to: "served" })}
                        className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">Served</button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Panel>
        </aside>
      </div>
    </StaffShell>
  );
}

function Stat({ label, value, warn }: { label: string; value: string | number; warn?: boolean }) {
  return (
    <span className={`rounded-full px-3 py-1 ${warn ? "bg-brand text-brand-ink" : "bg-surface-2"}`}>
      <span className="opacity-80">{label}</span> <strong className="tabular-nums">{value}</strong>
    </span>
  );
}

function Panel({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-line bg-surface p-4">
      <h2 className="mb-3 flex items-center justify-between font-semibold">
        {title}
        <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${count ? "bg-brand text-brand-ink" : "bg-surface-2 text-muted"}`}>{count}</span>
      </h2>
      <div className="space-y-2">{count === 0 ? <p className="text-sm text-muted">{empty}</p> : children}</div>
    </section>
  );
}

function CallCard({ call, now, busy, onAck, onDone }: {
  call: WaiterCall; now: number; busy: string | null; onAck: () => void; onDone: () => void;
}) {
  const waited = minutesSince(call.createdAt, now);
  const slow = call.status === "open" && waited >= 2;
  return (
    <div className={`animate-pop rounded-2xl border p-3 ${slow ? "border-red-500 bg-red-50 dark:bg-red-950" : "border-line"}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">
          <span aria-hidden>{CALL_LABEL[call.type].emoji}</span> Table {call.tableNumber} · {CALL_LABEL[call.type].label}
        </p>
        <span className={`font-mono text-sm tabular-nums ${slow ? "font-bold text-red-600" : "text-muted"}`} title="Time since the guest asked">
          {formatElapsed(call.createdAt, now)}
        </span>
      </div>
      {call.note && <p className="mt-1 text-sm">“{call.note}”</p>}
      <div className="mt-2 flex gap-2">
        {call.status === "open" ? (
          <button disabled={busy === `ack-${call.id}`} onClick={onAck} className="flex-1 rounded-xl bg-ink py-2 text-sm font-semibold text-bg disabled:opacity-50">On my way</button>
        ) : (
          <span className="flex-1 rounded-xl bg-surface-2 py-2 text-center text-sm text-muted">
            Acknowledged in {Math.max(0, Math.round((new Date(call.acknowledgedAt!).getTime() - new Date(call.createdAt).getTime()) / 1000))}s
          </span>
        )}
        <button disabled={busy === `done-${call.id}`} onClick={onDone} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold disabled:opacity-50">Done</button>
      </div>
    </div>
  );
}

function ApprovalCard({ order, now, busy, onApprove, onReject }: {
  order: Order; now: number; busy: string | null; onApprove: () => void; onReject: () => void;
}) {
  return (
    <div className="animate-pop rounded-2xl border border-sky-300 p-3 dark:border-sky-800">
      <div className="flex items-center justify-between">
        <p className="font-semibold">Table {order.tableNumber} · #{order.orderNumber}</p>
        <span className="font-mono text-sm tabular-nums text-muted">{formatElapsed(order.createdAt, now)}</span>
      </div>
      <ul className="mt-1 text-sm">
        {order.items.map((i) => (
          <li key={i.id}>{i.quantity}× {i.name}{i.notes && <span className="text-muted"> · “{i.notes}”</span>}</li>
        ))}
      </ul>
      {order.notes && <p className="mt-1 rounded-lg bg-amber-50 px-2 py-1 text-sm dark:bg-amber-950">📝 {order.notes}</p>}
      <div className="mt-2 flex items-center gap-2">
        <span className="mr-auto text-sm font-semibold tabular-nums">{formatMoney(order.total)}</span>
        <button disabled={busy === `reject-${order.id}`} onClick={onReject} className="rounded-xl border border-line px-3 py-2 text-sm font-semibold disabled:opacity-50">Reject</button>
        <button disabled={busy === `approve-${order.id}`} onClick={onApprove} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy === `approve-${order.id}` ? "Sending…" : "Approve → kitchen"}
        </button>
      </div>
    </div>
  );
}

function TableDetail({ table, orders, now, busy, onClose, onServe, onClear }: {
  table: StaffView["tables"][number];
  orders: Order[];
  now: number;
  busy: string | null;
  onClose: () => void;
  onServe: (itemId: string) => void;
  onClear: () => void;
}) {
  const bill = orders.filter((o) => o.status !== "cancelled").reduce((s, o) => s + o.total, 0);
  return (
    <section className="animate-pop mt-4 rounded-3xl border border-line bg-surface p-4" aria-label={`Table ${table.number} details`}>
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold">Table {table.number}</h2>
        <span className="text-sm text-muted">{TABLE_STATUS_LABEL[table.status]} · {table.seats} seats · {table.zone}</span>
        {table.sessionOpenedAt && <span className="text-sm text-muted">seated {formatElapsed(table.sessionOpenedAt, now)}</span>}
        <div className="ml-auto flex gap-2">
          {table.status !== "available" && (
            <button disabled={busy === `close-${table.id}`} onClick={onClear} className="rounded-xl bg-ink px-3 py-2 text-sm font-semibold text-bg disabled:opacity-50">Clear table</button>
          )}
          <button onClick={onClose} className="rounded-xl border border-line px-3 py-2 text-sm">Close</button>
        </div>
      </header>
      {orders.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No orders in this sitting yet.</p>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {orders.map((o) => (
            <div key={o.id} className="rounded-2xl border border-line p-3">
              <p className="flex justify-between text-sm font-semibold">
                <span>#{o.orderNumber} · {ORDER_STATUS_LABEL[o.status]}</span>
                <span className="tabular-nums">
                  {o.paymentStatus === "paid" && <span className="mr-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100">Paid online</span>}
                  {o.paymentStatus === "pending" && <span className="mr-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">Paying…</span>}
                  {formatMoney(o.total)}
                </span>
              </p>
              <ul className="mt-1 text-sm">
                {o.items.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-2 py-0.5">
                    <span className={i.status === "cancelled" ? "line-through opacity-60" : ""}>{i.quantity}× {i.name}</span>
                    {i.status === "ready" ? (
                      <button disabled={busy === `serve-${i.id}`} onClick={() => onServe(i.id)} className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">Served</button>
                    ) : (
                      <span className="text-xs text-muted">{i.status}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 text-right text-sm">
        Bill so far: <strong className="tabular-nums">{formatMoney(bill)}</strong>
        {orders.some((o) => o.paymentStatus === "paid") && (
          <> · Still to collect: <strong className="tabular-nums">{formatMoney(orders.filter((o) => o.status !== "cancelled" && o.paymentStatus !== "paid").reduce((s, o) => s + o.total, 0))}</strong></>
        )}
      </p>
    </section>
  );
}
