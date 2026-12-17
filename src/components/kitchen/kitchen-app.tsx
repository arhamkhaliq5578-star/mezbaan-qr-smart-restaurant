"use client";

import { useMemo, useState } from "react";
import { stationLoads } from "@/lib/domain/eta";
import { nextItemStatus, urgency, type Urgency } from "@/lib/domain/status";
import type { ItemStatus, KitchenStation, Order, OrderItem, StaffView } from "@/lib/domain/types";
import { useLiveData } from "@/lib/realtime/use-live-data";
import { api } from "@/components/ui/api";
import { formatElapsed, minutesSince, useNow } from "@/components/ui/use-now";
import { useNewIds, useStaffAlerts } from "@/components/staff/alerts";
import { StaffShell } from "@/components/staff/staff-shell";

interface Ticket {
  key: string;
  order: Order;
  station: KitchenStation;
  items: OrderItem[];
  lane: "new" | "cooking" | "ready";
}

const URGENCY_STYLE: Record<Urgency, string> = {
  fresh: "border-emerald-500",
  warning: "border-amber-500",
  late: "border-red-600 animate-pulse-ring",
};
const TIMER_STYLE: Record<Urgency, string> = {
  fresh: "bg-emerald-600", warning: "bg-amber-500", late: "bg-red-600",
};
const ITEM_BUTTON: Record<ItemStatus, string> = {
  pending: "bg-surface-2 hover:bg-orange-100 dark:hover:bg-orange-950",
  cooking: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-100",
  ready: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  served: "opacity-50",
  cancelled: "opacity-40 line-through",
};
const NEXT_LABEL: Partial<Record<ItemStatus, string>> = { pending: "Start", cooking: "Ready", ready: "Served" };

export function KitchenApp({ initial }: { initial: StaffView }) {
  const { data, live, refresh, error } = useLiveData<StaffView>("/api/staff/state", {
    restaurantId: initial.restaurant.id,
    initial,
  });
  const view = data ?? initial;
  const now = useNow(1000, view.serverTime);
  const [station, setStation] = useState<string>("all");
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const alerts = useStaffAlerts();

  const kitchenOrders = view.orders.filter((o) => !["awaiting_approval", "cancelled", "paid"].includes(o.status));
  const loads = useMemo(() => stationLoads(view.stations, view.orders), [view.stations, view.orders]);

  const tickets = useMemo(() => {
    const out: Ticket[] = [];
    for (const o of kitchenOrders) {
      for (const s of view.stations) {
        if (station !== "all" && station !== s.id) continue;
        const items = o.items.filter((i) => i.stationId === s.id && i.status !== "cancelled" && i.status !== "served");
        if (!items.length) continue;
        const lane = items.every((i) => i.status === "ready") ? "ready" : items.some((i) => i.status !== "pending") ? "cooking" : "new";
        out.push({ key: `${o.id}-${s.id}`, order: o, station: s, items, lane });
      }
    }
    return out.sort((a, b) => (a.order.approvedAt ?? "").localeCompare(b.order.approvedAt ?? ""));
  }, [kitchenOrders, view.stations, station]);

  useNewIds(kitchenOrders.map((o) => o.id), (ids) => {
    const o = kitchenOrders.find((x) => x.id === ids[0]);
    if (o) alerts.alert(`New ticket: table ${o.tableNumber}`, o.items.map((i) => `${i.quantity}× ${i.name}`).join(", "));
  });

  const advance = async (items: OrderItem[]) => {
    const moves = items.flatMap((i) => {
      const to = nextItemStatus(i.status);
      return to ? [{ id: i.id, to }] : [];
    });
    if (!moves.length) return;
    setActionError(null);
    setBusy((b) => new Set([...b, ...moves.map((m) => m.id)]));
    try {
      for (const m of moves) await api(`/api/staff/items/${m.id}`, { method: "POST", body: { to: m.to } });
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      await refresh();
      setBusy((b) => {
        const n = new Set(b);
        moves.forEach((m) => n.delete(m.id));
        return n;
      });
    }
  };

  const backedUp = loads.filter((l) => l.overloaded);

  return (
    <StaffShell
      title="Kitchen display"
      live={live}
      actions={!alerts.enabled && <button onClick={alerts.enable} className="rounded-full bg-accent px-3 py-1.5 font-semibold text-white">🔔 Enable alerts</button>}
    >
      <div className="space-y-3 p-4">
        {(error || actionError) && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{actionError ?? error}</p>
        )}
        {backedUp.map((l) => {
          const s = view.stations.find((x) => x.id === l.stationId)!;
          return (
            <p key={l.stationId} role="alert" className="rounded-2xl border border-red-400 bg-red-50 px-4 py-2 text-sm font-medium text-red-900 dark:bg-red-950 dark:text-red-100">
              ⚠️ {s.name} is backed up: {l.activeItems} items, about {l.waitMinutes} min of queued work. Consider pausing slow dishes or moving a cook.
            </p>
          );
        })}

        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          <StationTab active={station === "all"} onClick={() => setStation("all")} label="All stations" count={tickets.length} />
          {view.stations.map((s) => {
            const l = loads.find((x) => x.stationId === s.id)!;
            return (
              <StationTab key={s.id} active={station === s.id} onClick={() => setStation(s.id)} label={s.name} color={s.color}
                count={l.activeItems} sub={l.activeItems ? `~${l.waitMinutes}m queue` : "idle"} warn={l.overloaded} />
            );
          })}
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {(["new", "cooking", "ready"] as const).map((lane) => {
            const laneTickets = tickets.filter((t) => t.lane === lane);
            return (
              <section key={lane} aria-label={lane} className="min-h-[50vh] rounded-3xl bg-surface-2/60 p-3">
                <h2 className="mb-3 flex items-center justify-between px-1 font-semibold">
                  {lane === "new" ? "🆕 New" : lane === "cooking" ? "🔥 Cooking" : "✅ Ready for pickup"}
                  <span className="rounded-full bg-surface px-2 py-0.5 text-xs tabular-nums">{laneTickets.length}</span>
                </h2>
                <div className="space-y-3">
                  {laneTickets.length === 0 && <p className="px-1 text-sm text-muted">Nothing here.</p>}
                  {laneTickets.map((t) => (
                    <TicketCard key={t.key} ticket={t} now={now} busy={busy} onItem={(i) => advance([i])} onAll={() => advance(t.items)} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </StaffShell>
  );
}

function StationTab({ active, onClick, label, count, sub, color, warn }: {
  active: boolean; onClick: () => void; label: string; count: number; sub?: string; color?: string; warn?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 rounded-2xl border px-4 py-2 text-left transition ${active ? "border-ink bg-ink text-bg" : "border-line bg-surface"} ${warn ? "ring-2 ring-red-500" : ""}`}
    >
      <span className="flex items-center gap-2 font-semibold">
        {color && <span className="size-2.5 rounded-full" style={{ background: color }} />}
        {label}
        <span className="tabular-nums opacity-70">{count}</span>
      </span>
      {sub && <span className="text-xs opacity-70">{sub}</span>}
    </button>
  );
}

function TicketCard({ ticket, now, busy, onItem, onAll }: {
  ticket: Ticket; now: number; busy: Set<string>; onItem: (i: OrderItem) => void; onAll: () => void;
}) {
  const { order, station, items } = ticket;
  const since = order.approvedAt ?? order.createdAt;
  const expected = order.etaAt && order.approvedAt
    ? (new Date(order.etaAt).getTime() - new Date(order.approvedAt).getTime()) / 60_000
    : Math.max(...items.map((i) => i.prepMinutes));
  const u = ticket.lane === "ready" ? "fresh" : urgency(minutesSince(since, now), expected);
  const allLabel = ticket.lane === "new" ? "Start all" : ticket.lane === "cooking" ? "All ready" : "All picked up";

  return (
    <article className={`animate-pop overflow-hidden rounded-2xl border-l-8 bg-surface shadow-sm ${URGENCY_STYLE[u]}`}>
      <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div>
          <p className="text-lg font-black leading-none">T{order.tableNumber} <span className="text-sm font-semibold text-muted">#{order.orderNumber}</span></p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted"><span className="size-2 rounded-full" style={{ background: station.color }} />{station.name}</p>
        </div>
        <span className={`rounded-lg px-2 py-1 font-mono text-sm font-bold tabular-nums text-white ${TIMER_STYLE[u]}`} title="Time since approval">
          {formatElapsed(since, now)}
        </span>
      </header>
      <ul className="space-y-1.5 p-2">
        {items.map((i) => (
          <li key={i.id}>
            <button
              disabled={busy.has(i.id)}
              onClick={() => onItem(i)}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition active:scale-[0.99] disabled:opacity-50 ${ITEM_BUTTON[i.status]}`}
            >
              <span className="min-w-0">
                <span className="text-base font-bold tabular-nums">{i.quantity}×</span> <span className="font-semibold">{i.name}</span>
                {i.notes && <span className="block text-sm font-medium text-red-700 dark:text-red-300">⚠ {i.notes}</span>}
              </span>
              <span className="shrink-0 rounded-lg bg-ink/90 px-2 py-1 text-xs font-semibold text-bg">{NEXT_LABEL[i.status]} →</span>
            </button>
          </li>
        ))}
      </ul>
      {order.notes && <p className="mx-2 mb-2 rounded-lg bg-amber-50 px-2 py-1 text-sm dark:bg-amber-950">📝 {order.notes}</p>}
      {items.length > 1 && (
        <button onClick={onAll} className="w-full border-t border-line py-2 text-sm font-semibold text-muted hover:bg-surface-2">{allLabel}</button>
      )}
    </article>
  );
}
