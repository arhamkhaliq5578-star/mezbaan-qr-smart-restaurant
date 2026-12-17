"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cartTotals, formatMoney } from "@/lib/domain/pricing";
import { OUTSIDE_MESSAGE } from "@/lib/domain/geo";
import type { PublicHub } from "@/lib/domain/settings";
import type { GuestView, Menu, MenuItem, WaiterCallType } from "@/lib/domain/types";
import { useLiveData } from "@/lib/realtime/use-live-data";
import { api } from "@/components/ui/api";
import { LiveDot } from "@/components/ui/live-dot";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { MenuBrowser } from "./menu-browser";
import { OrderTracker } from "./order-tracker";
import { CartSheet, DishSheet, WaiterSheet } from "./sheets";
import { PaySheet } from "./pay-sheet";
import { TableHub } from "./table-hub";
import { useCart } from "./use-cart";
import { useGeofence } from "./use-geofence";

type Tab = "hub" | "menu" | "orders";
type HubView = GuestView & { hub: PublicHub };

export function CustomerApp({ menu: initialMenu, tableNumber, token, initialView, source, payRef = null }: {
  menu: Menu;
  tableNumber: number;
  token: string;
  initialView: HubView;
  /** How the guest arrived: NFC tap or QR scan (?source=nfc|qr). */
  source: "nfc" | "qr" | "link";
  /** Set when the guest comes back from a payment gateway (?pay=ref). */
  payRef?: string | null;
}) {
  const cart = useCart(tableNumber);
  const rid = initialMenu.restaurant.id;
  const { data: view, live, setData } = useLiveData<HubView>(`/api/table/${tableNumber}/state`, {
    restaurantId: rid,
    tableId: initialView.table.id,
    tableToken: token,
    initial: initialView,
    kinds: ["order", "item", "call", "table", "settings", "payment"],
  });
  // Owner menu edits show up live.
  const { data: liveMenu } = useLiveData<Menu>(`/api/menu?restaurant=${rid}`, { restaurantId: rid, initial: initialMenu, kinds: ["menu"] });
  const menu = liveMenu ?? initialMenu;
  const [tab, setTab] = useState<Tab>("hub");
  const [dish, setDish] = useState<MenuItem | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [waiterOpen, setWaiterOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(!!payRef);
  const [returnedRef, setReturnedRef] = useState(payRef);
  const [placing, setPlacing] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [calling, setCalling] = useState<WaiterCallType | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  // Opening the menu "checks in" the table, so staff see it as Ordering.
  useEffect(() => {
    api<GuestView>(`/api/table/${tableNumber}/checkin`, { method: "POST", token, body: { source } })
      .then((v) => setData((prev) => (prev ? { ...prev, ...v } : prev)))
      .catch(() => {});
  }, [tableNumber, token, setData, source]);

  // Friendly nudges when staff act on this table.
  const prev = useRef(initialView);
  useEffect(() => {
    if (!view) return;
    const before = new Map(prev.current.orders.map((o) => [o.id, o.status]));
    for (const o of view.orders) {
      const was = before.get(o.id);
      if (was === "awaiting_approval" && o.status === "sent_to_kitchen") flash(`Order #${o.orderNumber} confirmed and sent to the kitchen 👨‍🍳`);
      if (was && was !== "ready" && o.status === "ready") flash(`Order #${o.orderNumber} is ready and on its way! 🛎️`);
    }
    const ackedBefore = new Set(prev.current.calls.filter((c) => c.status === "acknowledged").map((c) => c.id));
    if (view.calls.some((c) => c.status === "acknowledged" && !ackedBefore.has(c.id))) flash("A waiter is on the way 🙋");
    prev.current = view;
  }, [view, flash]);

  const g = view ?? initialView;
  const hub = g.hub;
  const geo = useGeofence(hub.geofence);
  const hasConfirmedOrder = g.orders.some((o) => o.status !== "cancelled" && o.status !== "awaiting_approval");
  const totals = cartTotals(cart.lines, menu.items, menu.restaurant.taxRate, menu.restaurant.serviceRate);
  const activeOrders = g.orders.filter((o) => !["served", "paid", "cancelled"].includes(o.status)).length;
  // Phase 3: approved orders not yet paid.
  const dueOrders = g.orders.filter((o) => o.paymentStatus === "unpaid" && o.status !== "awaiting_approval" && o.status !== "cancelled");
  const due = Math.round(dueOrders.reduce((n, o) => n + o.total, 0) * 100) / 100;
  const canPay = hub.payments.online.length > 0 || hub.payments.counter;
  const closePay = useCallback(() => {
    setPayOpen(false);
    if (returnedRef) {
      setReturnedRef(null);
      const u = new URL(window.location.href);
      u.searchParams.delete("pay");
      window.history.replaceState(null, "", u);
    }
  }, [returnedRef]);

  const placeOrder = async (notes: string) => {
    setPlacing(true);
    setOrderError(null);
    try {
      const res = await api<{ view: GuestView }>(`/api/table/${tableNumber}/orders`, {
        token,
        location: geo.header,
        body: { lines: cart.lines, notes: notes.trim() || undefined },
      });
      setData((prev) => (prev ? { ...prev, ...res.view } : prev));
      cart.clear();
      setCartOpen(false);
      setTab("orders");
      flash("Order sent! A waiter will confirm it shortly.");
    } catch (e) {
      setOrderError((e as Error).message);
    } finally {
      setPlacing(false);
    }
  };

  const callWaiter = async (type: WaiterCallType, note?: string) => {
    setCalling(type);
    setCallError(null);
    try {
      const res = await api<{ view: GuestView }>(`/api/table/${tableNumber}/calls`, {
        token,
        location: geo.header,
        body: { type, note: note?.trim() || undefined },
      });
      setData((prev) => (prev ? { ...prev, ...res.view } : prev));
      flash("Request sent to the staff ✓");
    } catch (e) {
      setCallError((e as Error).message);
    } finally {
      setCalling(null);
    }
  };

  return (
    <div
      className="mx-auto min-h-dvh max-w-xl pb-40"
      style={{ "--brand": hub.brandColor, "--accent": hub.accentColor, "--brand-ink": "#ffffff" } as React.CSSProperties}
    >
      <header className="sticky top-0 z-30 flex h-[60px] items-center justify-between gap-3 border-b border-line bg-bg/95 px-4 backdrop-blur">
        <div className="min-w-0">
          <p className="truncate text-lg font-black tracking-tight text-brand">{hub.name}<span className="ml-1.5 text-[10px] font-medium uppercase tracking-widest text-muted">by Mezbaan</span></p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-surface-2 px-3 py-1 text-sm font-semibold">Table {g.table.number}</span>
          <ThemeToggle />
        </div>
      </header>

      <main className="px-4">
        {tab === "hub" ? (
          <TableHub
            hub={hub} tableNumber={tableNumber} token={token} geo={geo} location={geo.header}
            hasConfirmedOrder={hasConfirmedOrder} activeOrders={activeOrders}
            onMenu={() => setTab("menu")} onOrders={() => setTab("orders")} onWaiter={() => setWaiterOpen(true)} flash={flash}
            due={canPay ? due : 0} onPay={() => setPayOpen(true)}
          />
        ) : tab === "menu" ? (
          <>
            <section className="pt-4">
              <p className="text-sm text-muted">Khush aamdeed! Welcome to</p>
              <h1 className="text-2xl font-black tracking-tight">{hub.name}, {g.table.zone}</h1>
              <div className="mt-1"><LiveDot live={live} /></div>
              {!geo.allowed && geo.status !== "checking" && (
                <p role="status" className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                  📍 Menu is view-only. {OUTSIDE_MESSAGE}
                </p>
              )}
            </section>
            <MenuBrowser menu={menu} countOf={cart.countOf} onOpen={setDish} onBump={cart.bump} />
          </>
        ) : (
          <>
            <OrderTracker orders={g.orders} serverTime={g.serverTime} onBrowse={() => setTab("menu")} />
            {canPay && due > 0 && (
              <button onClick={() => setPayOpen(true)}
                className="mt-4 flex w-full items-center justify-between rounded-2xl bg-ink px-5 py-4 font-semibold text-bg shadow-lg">
                <span>💳 Pay bill</span><span className="tabular-nums">{formatMoney(due)}</span>
              </button>
            )}
          </>
        )}
      </main>

      {/* Call waiter */}
      {hub.features.callWaiter && tab !== "hub" && <button
        onClick={() => setWaiterOpen(true)}
        className={`fixed right-4 z-30 flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-3 font-semibold shadow-lg transition active:scale-95 ${
          cart.lines.length ? "bottom-[150px]" : "bottom-[84px]"
        } ${g.calls.length ? "animate-pulse-ring" : ""}`}
        aria-label="Call a waiter"
      >
        <span aria-hidden>🛎️</span>{" "}
        {g.calls.length === 0 ? "Call waiter" : g.calls.every((c) => c.status === "acknowledged") ? "Waiter on the way" : "Waiter called"}
      </button>}

      {/* Cart bar */}
      {cart.lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-[68px] z-30 mx-auto max-w-xl px-4">
          <button
            onClick={() => {
              setOrderError(null);
              setCartOpen(true);
            }}
            className="animate-pop flex w-full items-center justify-between rounded-2xl bg-brand px-5 py-4 font-semibold text-brand-ink shadow-xl"
          >
            <span className="grid size-7 place-items-center rounded-full bg-black/20 text-sm tabular-nums">{totals.itemCount}</span>
            <span>View cart</span>
            <span className="tabular-nums">{formatMoney(totals.total)}</span>
          </button>
        </div>
      )}

      {/* Bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto flex max-w-xl border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur" aria-label="Sections">
        {([
          ["hub", "🏠", "Home"],
          ["menu", "🍽️", "Menu"],
          ["orders", "🧾", "My orders"],
        ] as const).map(([id, icon, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-current={tab === id ? "page" : undefined}
            className={`relative flex h-[60px] flex-1 flex-col items-center justify-center text-xs font-medium ${tab === id ? "text-brand" : "text-muted"}`}
          >
            <span className="text-xl" aria-hidden>{icon}</span>
            {label}
            {id === "orders" && activeOrders > 0 && (
              <span className="absolute right-[calc(50%-28px)] top-2 grid size-5 place-items-center rounded-full bg-brand text-[10px] font-bold text-brand-ink">{activeOrders}</span>
            )}
          </button>
        ))}
      </nav>

      <DishSheet
        item={dish}
        menu={menu}
        onClose={() => setDish(null)}
        onAdd={(id, qty, notes) => {
          cart.add(id, qty, notes);
          flash(`Added to cart ✓`);
        }}
      />
      <CartSheet
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        lines={cart.lines}
        menu={menu}
        onQuantity={cart.setQuantity}
        onPlace={placeOrder}
        placing={placing}
        error={orderError ?? (geo.allowed ? null : OUTSIDE_MESSAGE)}
        blocked={!geo.allowed}
      />
      <WaiterSheet
        open={waiterOpen}
        onClose={() => setWaiterOpen(false)}
        calls={g.calls}
        onCall={callWaiter}
        sending={calling}
        error={callError ?? (geo.allowed ? null : OUTSIDE_MESSAGE)}
        blocked={!geo.allowed}
      />

      <PaySheet
        open={payOpen}
        onClose={closePay}
        tableNumber={tableNumber}
        token={token}
        location={geo.header}
        blocked={!geo.allowed}
        returnedRef={returnedRef}
        refreshKey={g}
        onCounter={() => flash("The staff will bring your bill ✓")}
      />

      {toast && (
        <div role="status" className="animate-pop fixed inset-x-0 top-[72px] z-[60] mx-auto w-fit max-w-[90vw] rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-bg shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
