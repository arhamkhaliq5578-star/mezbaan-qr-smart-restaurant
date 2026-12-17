import { randomUUID } from "node:crypto";
import { computeTotals } from "@/lib/domain/pricing";
import { canAdvance, deriveTableStatus, rollupOrderStatus } from "@/lib/domain/status";
import type {
  CartLine, DiningTable, GuestView, ItemStatus, Menu, Order, OrderItem, StaffView, TableSession,
  WaiterCall, WaiterCallStatus, WaiterCallType,
} from "@/lib/domain/types";
import { DomainError, type Repo } from "./repo";
import * as seed from "./seed";

/**
 * Demo-mode store. Follows the same rules as the Postgres functions in
 * supabase/migrations/0002_order_functions.sql (tests/memory-repo.test.ts checks both agree).
 */
export class MemoryRepo implements Repo {
  readonly kind = "memory" as const;
  private menu: Menu = {
    restaurant: { ...seed.restaurant },
    stations: seed.stations.map((s) => ({ ...s })),
    categories: seed.categories.map((c) => ({ ...c })),
    items: seed.menuItems.map((m) => ({ ...m })),
  };
  private tables: DiningTable[] = seed.tables.map((t) => ({ ...t }));
  private sessions: TableSession[] = [];
  private orders: Order[] = [];
  private calls: WaiterCall[] = [];

  constructor(private now: () => Date = () => new Date()) {}

  private iso = () => this.now().toISOString();
  private table(id: string) {
    const t = this.tables.find((x) => x.id === id);
    if (!t) throw new DomainError("Unknown table", 404);
    return t;
  }
  private openSessionOf(tableId: string) {
    return this.sessions.find((s) => s.tableId === tableId && !s.closedAt);
  }
  private order(id: string) {
    const o = this.orders.find((x) => x.id === id);
    if (!o) throw new DomainError("Unknown order", 404);
    return o;
  }
  private refreshTable(tableId: string) {
    const t = this.table(tableId);
    const session = this.openSessionOf(tableId);
    t.status = deriveTableStatus({
      hasOpenSession: !!session,
      orders: session ? this.orders.filter((o) => o.sessionId === session.id) : [],
      openCalls: this.calls.filter((c) => c.tableId === tableId && c.status !== "resolved"),
    });
  }
  private recalc(o: Order) {
    const live = o.items.filter((i) => i.status !== "cancelled");
    const t = computeTotals(live, this.menu.restaurant.taxRate, this.menu.restaurant.serviceRate);
    Object.assign(o, { subtotal: t.subtotal, tax: t.tax, serviceCharge: t.serviceCharge, total: t.total });
  }

  async restaurantId() {
    return this.menu.restaurant.id;
  }

  async getMenu(): Promise<Menu> {
    return structuredClone(this.menu);
  }

  async findTable(number: number, token: string) {
    const t = this.tables.find((x) => x.number === number && x.qrToken === token);
    return t ? { ...t } : null;
  }

  async openSession(tableId: string) {
    this.table(tableId);
    let s = this.openSessionOf(tableId);
    if (!s) {
      s = { id: randomUUID(), tableId, openedAt: this.iso(), closedAt: null };
      this.sessions.push(s);
      this.refreshTable(tableId);
    }
    return s.id;
  }

  async getGuestView(tableId: string): Promise<GuestView> {
    const t = this.table(tableId);
    const session = this.openSessionOf(tableId);
    return structuredClone({
      table: { id: t.id, number: t.number, label: t.label, zone: t.zone, seats: t.seats, status: t.status },
      sessionId: session?.id ?? null,
      orders: session ? this.orders.filter((o) => o.sessionId === session.id) : [],
      calls: this.calls.filter((c) => c.tableId === tableId && c.status !== "resolved"),
      serverTime: this.iso(),
    });
  }

  async getStaffView(): Promise<StaffView> {
    const open = new Set(this.sessions.filter((s) => !s.closedAt).map((s) => s.id));
    return structuredClone({
      restaurant: this.menu.restaurant,
      stations: this.menu.stations,
      tables: this.tables.map((t) => ({ ...t, sessionOpenedAt: this.openSessionOf(t.id)?.openedAt ?? null })),
      orders: this.orders.filter((o) => open.has(o.sessionId)),
      calls: this.calls.filter((c) => c.status !== "resolved"),
      serverTime: this.iso(),
    });
  }

  async placeOrder(tableId: string, lines: CartLine[], notes?: string) {
    const t = this.table(tableId);
    if (lines.length === 0) throw new DomainError("Order must contain at least one item");
    if (lines.length > 40) throw new DomainError("Too many lines in one order");
    const items = lines.map((l) => {
      const m = this.menu.items.find((x) => x.id === l.menuItemId);
      if (!m) throw new DomainError(`Menu item ${l.menuItemId} not found`, 404);
      if (!m.isAvailable) throw new DomainError(`${m.name} is sold out`, 409);
      if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 50) throw new DomainError("Invalid quantity");
      return { m, l };
    });
    const sessionId = await this.openSession(tableId);
    const orderId = randomUUID();
    const order: Order = {
      id: orderId,
      tableId,
      tableNumber: t.number,
      sessionId,
      orderNumber: this.orders.length + 1,
      status: "awaiting_approval",
      notes: notes?.trim() || null,
      subtotal: 0, tax: 0, serviceCharge: 0, total: 0,
      etaAt: null,
      approvedAt: null,
      createdAt: this.iso(),
      items: items.map(({ m, l }): OrderItem => ({
        id: randomUUID(),
        orderId,
        menuItemId: m.id,
        stationId: m.stationId,
        name: m.name,
        unitPrice: m.price,
        quantity: l.quantity,
        notes: l.notes?.trim() || null,
        status: "pending",
        prepMinutes: m.prepMinutes,
        startedAt: null, readyAt: null, servedAt: null,
      })),
    };
    this.recalc(order);
    this.orders.push(order);
    this.refreshTable(tableId);
    return { orderId };
  }

  async approveOrder(orderId: string, etaMinutes: number) {
    const o = this.order(orderId);
    if (o.status !== "awaiting_approval") throw new DomainError("Order is not awaiting approval", 409);
    o.status = "sent_to_kitchen";
    o.approvedAt = this.iso();
    o.etaAt = new Date(this.now().getTime() + etaMinutes * 60_000).toISOString();
    this.refreshTable(o.tableId);
  }

  async cancelOrder(orderId: string) {
    const o = this.order(orderId);
    if (o.status !== "awaiting_approval" && o.status !== "sent_to_kitchen") {
      throw new DomainError("Only orders that are not cooking yet can be cancelled", 409);
    }
    o.status = "cancelled";
    o.items.forEach((i) => (i.status = "cancelled"));
    this.recalc(o);
    this.refreshTable(o.tableId);
  }

  async advanceItem(itemId: string, to: ItemStatus) {
    const o = this.orders.find((x) => x.items.some((i) => i.id === itemId));
    if (!o) throw new DomainError("Unknown order item", 404);
    if (o.status === "awaiting_approval" || o.status === "cancelled" || o.status === "paid") {
      throw new DomainError("Order is not in the kitchen", 409);
    }
    const item = o.items.find((i) => i.id === itemId)!;
    if (!canAdvance(item.status, to)) throw new DomainError(`Cannot move item from ${item.status} to ${to}`, 409);
    const now = this.iso();
    if (to === "cooking" || to === "ready") item.startedAt ??= now;
    if (to === "ready") item.readyAt = now;
    if (to === "served") item.servedAt = now;
    item.status = to;
    o.status = rollupOrderStatus(o.status, o.items);
    this.refreshTable(o.tableId);
  }

  async createCall(tableId: string, type: WaiterCallType, note?: string) {
    const t = this.table(tableId);
    const existing = this.calls.find((c) => c.tableId === tableId && c.type === type && c.status !== "resolved");
    if (existing) return { callId: existing.id };
    await this.openSession(tableId);
    const call: WaiterCall = {
      id: randomUUID(), tableId, tableNumber: t.number, type, note: note?.trim() || null,
      status: "open", createdAt: this.iso(), acknowledgedAt: null, resolvedAt: null,
    };
    this.calls.push(call);
    this.refreshTable(tableId);
    return { callId: call.id };
  }

  async updateCall(callId: string, status: Exclude<WaiterCallStatus, "open">) {
    const c = this.calls.find((x) => x.id === callId);
    if (!c) throw new DomainError("Unknown waiter call", 404);
    const now = this.iso();
    if (status === "acknowledged") {
      if (c.status !== "open") throw new DomainError("Waiter call already handled", 409);
      c.acknowledgedAt = now;
    } else {
      if (c.status === "resolved") throw new DomainError("Waiter call already handled", 409);
      c.acknowledgedAt ??= now;
      c.resolvedAt = now;
    }
    c.status = status;
    this.refreshTable(c.tableId);
  }

  async closeTable(tableId: string) {
    this.table(tableId);
    const now = this.iso();
    for (const c of this.calls) {
      if (c.tableId === tableId && c.status !== "resolved") {
        c.status = "resolved";
        c.acknowledgedAt ??= now;
        c.resolvedAt = now;
      }
    }
    const s = this.openSessionOf(tableId);
    if (s) s.closedAt = now;
    this.refreshTable(tableId);
  }

  async tableOf(ref: { orderId?: string; itemId?: string; callId?: string }) {
    if (ref.orderId) return this.orders.find((o) => o.id === ref.orderId)?.tableId ?? null;
    if (ref.itemId) return this.orders.find((o) => o.items.some((i) => i.id === ref.itemId))?.tableId ?? null;
    if (ref.callId) return this.calls.find((c) => c.id === ref.callId)?.tableId ?? null;
    return null;
  }
}
