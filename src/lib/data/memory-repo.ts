import { randomUUID } from "node:crypto";
import { computeTotals } from "@/lib/domain/pricing";
import { canAdvance, deriveTableStatus, rollupOrderStatus } from "@/lib/domain/status";
import type {
  CartLine, DiningTable, GuestView, ItemStatus, Menu, Order, OrderItem, StaffView, TableSession,
  WaiterCall, WaiterCallStatus, WaiterCallType,
} from "@/lib/domain/types";
import { randomBytes } from "node:crypto";
import { cooldownRemainingMs, visitDelta } from "@/lib/domain/loyalty";
import {
  DEFAULT_SETTINGS, type Feedback, type LoyaltyMember, type OwnerStats, type PlatformRestaurant, type RestaurantSettings,
} from "@/lib/domain/settings";
import { hashPin } from "@/lib/server/pin";
import {
  DomainError, type CategoryInput, type FeedbackInput, type LoyaltySource, type MenuItemInput, type NewRestaurant,
  type Repo, type RestaurantAccount, type RestaurantPatch, type ScanSource, type SettingsPatch,
} from "./repo";
import * as seed from "./seed";
import { billableOrders, computeBill } from "@/lib/payments/bill";
import type { Gateway, GatewayMode, Payment } from "@/lib/payments/types";
import type { PaymentEventInput, PaymentOutcome, StartPaymentInput } from "./repo";

/**
 * Demo-mode store. Follows the same rules as the Postgres functions in
 * supabase/migrations/0002_order_functions.sql (tests/memory-repo.test.ts checks both agree).
 */
export class MemoryRepo implements Repo {
  readonly kind = "memory" as const;
  /** Default restaurant's menu; other restaurants (Phase 2) live in `menus`. */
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
  // Phase 2 state
  private menus = new Map<string, Menu>([[seed.restaurant.id, this.menu]]);
  private accounts: (RestaurantAccount & { createdAt: string })[] = [{
    id: seed.restaurant.id, name: seed.restaurant.name, slug: seed.restaurant.slug, ...seed.restaurantAccount,
    ownerPinHash: hashPin(seed.DEMO_OWNER_PIN), createdAt: new Date().toISOString(),
  }];
  private settings = new Map<string, RestaurantSettings>([[seed.restaurant.id, structuredClone(seed.demoSettings)]]);
  private members: LoyaltyMember[] = [];
  private loyaltyTx: { memberId: string; kind: "visit" | "redeem"; at: string }[] = [];
  private feedback: (Feedback & { restaurantId: string })[] = [];
  private scans: { restaurantId: string; source: ScanSource; at: string }[] = [];
  // Phase 3 state
  private payments: Payment[] = [];
  private paymentEvents = new Set<string>();
  private paymentAccounts: { restaurantId: string; gateway: Gateway; mode: GatewayMode; credentialsEnc: string; updatedAt: string }[] = [];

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
  private menuOf(restaurantId?: string) {
    const m = this.menus.get(restaurantId ?? this.menu.restaurant.id);
    if (!m) throw new DomainError("Unknown restaurant", 404);
    return m;
  }
  private recalc(o: Order) {
    const live = o.items.filter((i) => i.status !== "cancelled");
    const r = this.menuOf(this.table(o.tableId).restaurantId).restaurant;
    const t = computeTotals(live, r.taxRate, r.serviceRate);
    Object.assign(o, { subtotal: t.subtotal, tax: t.tax, serviceCharge: t.serviceCharge, total: t.total });
  }

  async restaurantId() {
    return this.menu.restaurant.id;
  }

  async getMenu(restaurantId?: string): Promise<Menu> {
    return structuredClone(this.menuOf(restaurantId));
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

  async getStaffView(restaurantId?: string): Promise<StaffView> {
    const menu = this.menuOf(restaurantId);
    const tables = this.tables.filter((t) => t.restaurantId === menu.restaurant.id);
    const ids = new Set(tables.map((t) => t.id));
    const open = new Set(this.sessions.filter((s) => !s.closedAt).map((s) => s.id));
    return structuredClone({
      restaurant: menu.restaurant,
      stations: menu.stations,
      tables: tables.map((t) => ({ ...t, sessionOpenedAt: this.openSessionOf(t.id)?.openedAt ?? null })),
      orders: this.orders.filter((o) => open.has(o.sessionId) && ids.has(o.tableId)),
      calls: this.calls.filter((c) => c.status !== "resolved" && ids.has(c.tableId)),
      serverTime: this.iso(),
    });
  }

  async placeOrder(tableId: string, lines: CartLine[], notes?: string) {
    const t = this.table(tableId);
    if (lines.length === 0) throw new DomainError("Order must contain at least one item");
    if (lines.length > 40) throw new DomainError("Too many lines in one order");
    const items = lines.map((l) => {
      const m = this.menuOf(t.restaurantId).items.find((x) => x.id === l.menuItemId);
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
      orderNumber: this.orders.filter((o) => this.table(o.tableId).restaurantId === t.restaurantId).length + 1,
      status: "awaiting_approval",
      notes: notes?.trim() || null,
      subtotal: 0, tax: 0, serviceCharge: 0, total: 0,
      etaAt: null,
      approvedAt: null,
      createdAt: this.iso(),
      paymentStatus: "unpaid",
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

  // ════════════════════════════ Phase 2 ════════════════════════════

  private account(id: string) {
    const a = this.accounts.find((x) => x.id === id);
    if (!a) throw new DomainError("Unknown restaurant", 404);
    return a;
  }

  async listRestaurants(): Promise<PlatformRestaurant[]> {
    const today = new Date(this.now());
    today.setHours(0, 0, 0, 0);
    return this.accounts.map((a) => {
      const tables = this.tables.filter((t) => t.restaurantId === a.id);
      const ids = new Set(tables.map((t) => t.id));
      return {
        id: a.id, name: a.name, slug: a.slug, status: a.status, plan: a.plan, ownerEmail: a.ownerEmail,
        hasOwnerPin: !!a.ownerPinHash, allowedModules: [...a.allowedModules], createdAt: a.createdAt,
        stats: {
          tables: tables.length,
          activeTables: tables.filter((t) => this.openSessionOf(t.id)).length,
          loyaltyMembers: this.members.filter((m) => m.restaurantId === a.id).length,
          ordersToday: this.orders.filter((o) => ids.has(o.tableId) && new Date(o.createdAt) >= today).length,
          scansNfc: this.scans.filter((x) => x.restaurantId === a.id && x.source === "nfc").length,
          scansQr: this.scans.filter((x) => x.restaurantId === a.id && x.source === "qr").length,
        },
      };
    });
  }

  async getAccount(id: string) {
    const a = this.accounts.find((x) => x.id === id);
    return a ? { ...a, allowedModules: [...a.allowedModules] } : null;
  }

  async findAccountBySlug(slug: string) {
    const a = this.accounts.find((x) => x.slug === slug);
    return a ? { ...a, allowedModules: [...a.allowedModules] } : null;
  }

  async createRestaurant(input: NewRestaurant) {
    if (this.accounts.some((a) => a.slug === input.slug)) throw new DomainError("That slug is already taken", 409);
    const id = randomUUID();
    this.accounts.push({
      id, name: input.name, slug: input.slug, status: "active", plan: input.plan, ownerEmail: input.ownerEmail ?? null,
      ownerPinHash: input.ownerPin ? hashPin(input.ownerPin) : null, allowedModules: [...input.allowedModules],
      createdAt: this.iso(),
    });
    // New restaurants start with the standard stations and an empty menu.
    this.menus.set(id, {
      restaurant: { ...seed.restaurant, id, name: input.name, slug: input.slug, wifiSsid: null, wifiPassword: null },
      stations: seed.stations.map((st) => ({ ...st, id: randomUUID() })),
      categories: [],
      items: [],
    });
    this.settings.set(id, { ...structuredClone(DEFAULT_SETTINGS), displayName: input.name });
    for (let n = 1; n <= input.tableCount; n++) {
      this.tables.push({
        id: randomUUID(), restaurantId: id, number: n, label: null, seats: 4, zone: "Main Hall",
        posX: (n - 1) % 4, posY: Math.floor((n - 1) / 4), shape: "square",
        qrToken: randomBytes(12).toString("hex"), status: "available",
      });
    }
    return { id };
  }

  async updateRestaurant(id: string, patch: RestaurantPatch) {
    const a = this.account(id);
    if (patch.name) {
      a.name = patch.name;
      this.menuOf(id).restaurant.name = patch.name;
    }
    if (patch.status) a.status = patch.status;
    if (patch.plan) a.plan = patch.plan;
    if (patch.ownerEmail !== undefined) a.ownerEmail = patch.ownerEmail ?? null;
    if (patch.allowedModules) a.allowedModules = [...patch.allowedModules];
    if (patch.ownerPin) a.ownerPinHash = hashPin(patch.ownerPin);
  }

  async restaurantOfTable(tableId: string) {
    return this.tables.find((t) => t.id === tableId)?.restaurantId ?? null;
  }

  async getSettings(restaurantId: string) {
    const s = this.settings.get(restaurantId);
    if (!s) throw new DomainError("Unknown restaurant", 404);
    return structuredClone(s);
  }

  async updateSettings(restaurantId: string, patch: SettingsPatch) {
    const s = await this.getSettings(restaurantId);
    const next: RestaurantSettings = { ...s, ...patch, features: { ...s.features, ...patch.features } };
    if (next.geofenceEnabled && (next.geofenceLat === null || next.geofenceLng === null)) {
      throw new DomainError("Set the restaurant's location before turning the geofence on");
    }
    if (next.tierGoldVisits <= next.tierSilverVisits) throw new DomainError("Gold needs more visits than Silver");
    this.settings.set(restaurantId, next);
    const r = this.menuOf(restaurantId).restaurant;
    r.wifiSsid = next.wifiSsid;
    r.wifiPassword = next.wifiPassword;
    return structuredClone(next);
  }

  async saveCategory(restaurantId: string, input: CategoryInput) {
    const menu = this.menuOf(restaurantId);
    if (menu.categories.some((c) => c.name.toLowerCase() === input.name.toLowerCase() && c.id !== input.id)) {
      throw new DomainError("A category with that name already exists", 409);
    }
    if (input.id) {
      const c = menu.categories.find((x) => x.id === input.id);
      if (!c) throw new DomainError("Unknown category", 404);
      Object.assign(c, { name: input.name, nameUr: input.nameUr ?? null, sortOrder: input.sortOrder ?? c.sortOrder });
      return { id: c.id };
    }
    const id = randomUUID();
    menu.categories.push({ id, name: input.name, nameUr: input.nameUr ?? null, sortOrder: input.sortOrder ?? menu.categories.length });
    menu.categories.sort((a, b) => a.sortOrder - b.sortOrder);
    return { id };
  }

  async deleteCategory(restaurantId: string, id: string) {
    const menu = this.menuOf(restaurantId);
    if (menu.items.some((m) => m.categoryId === id)) throw new DomainError("Move or delete this category's dishes first", 409);
    menu.categories = menu.categories.filter((c) => c.id !== id);
  }

  async saveMenuItem(restaurantId: string, input: MenuItemInput) {
    const menu = this.menuOf(restaurantId);
    if (!menu.categories.some((c) => c.id === input.categoryId)) throw new DomainError("Pick a category", 400);
    if (!menu.stations.some((st) => st.id === input.stationId)) throw new DomainError("Pick a kitchen station", 400);
    if (menu.items.some((m) => m.name.toLowerCase() === input.name.toLowerCase() && m.id !== input.id)) {
      throw new DomainError("A dish with that name already exists", 409);
    }
    const fields = {
      categoryId: input.categoryId, stationId: input.stationId, name: input.name, nameUr: input.nameUr ?? null,
      description: input.description, imageUrl: input.imageUrl ?? null, price: input.price, portion: input.portion ?? null,
      serves: input.serves, spice: input.spice, allergens: input.allergens, dietaryTags: input.dietaryTags,
      prepMinutes: input.prepMinutes, isAvailable: input.isAvailable,
    };
    if (input.id) {
      const m = menu.items.find((x) => x.id === input.id);
      if (!m) throw new DomainError("Unknown dish", 404);
      Object.assign(m, fields);
      return { id: m.id };
    }
    const id = randomUUID();
    menu.items.push({ id, ...fields, isCombo: false, upsellTags: [] });
    return { id };
  }

  async deleteMenuItem(restaurantId: string, id: string) {
    const menu = this.menuOf(restaurantId);
    if (this.orders.some((o) => o.items.some((i) => i.menuItemId === id))) {
      throw new DomainError("This dish is on past orders. Mark it unavailable instead.", 409);
    }
    menu.items = menu.items.filter((m) => m.id !== id);
  }

  async loyaltySignup(restaurantId: string, phone: string, name: string) {
    this.account(restaurantId);
    const existing = this.members.find((m) => m.restaurantId === restaurantId && m.phone === phone);
    if (existing) return { ...existing };
    const m: LoyaltyMember = {
      id: randomUUID(), restaurantId, phone, name, cardCode: `MZ${randomBytes(6).toString("hex").toUpperCase()}`,
      stamps: 0, points: 0, visits: 0, rewardsRedeemed: 0, lastStampAt: null, createdAt: this.iso(),
    };
    this.members.push(m);
    return { ...m };
  }

  async findMember(restaurantId: string, by: { phone?: string; code?: string; id?: string }) {
    const m = this.members.find((x) => x.restaurantId === restaurantId &&
      ((by.id && x.id === by.id) || (by.phone && x.phone === by.phone) || (by.code && x.cardCode === by.code.toUpperCase())));
    return m ? { ...m } : null;
  }

  async loyaltyVisit(memberId: string, _source: LoyaltySource, _tableId?: string | null, spend = 0) {
    const m = this.members.find((x) => x.id === memberId);
    if (!m) throw new DomainError("Loyalty member not found", 404);
    const s = await this.getSettings(m.restaurantId);
    const wait = cooldownRemainingMs(m.lastStampAt, s.stampCooldownHours, this.now().getTime());
    if (wait > 0) {
      const next = new Date(this.now().getTime() + wait).toISOString().slice(0, 16).replace("T", " ");
      throw new DomainError(`Already stamped for this visit. Next stamp after ${next}`, 409);
    }
    const d = visitDelta(s, spend);
    m.stamps += d.stamps;
    m.points += d.points;
    m.visits += 1;
    m.lastStampAt = this.iso();
    this.loyaltyTx.push({ memberId, kind: "visit", at: m.lastStampAt });
    return { ...m };
  }

  async loyaltyRedeem(memberId: string) {
    const m = this.members.find((x) => x.id === memberId);
    if (!m) throw new DomainError("Loyalty member not found", 404);
    const s = await this.getSettings(m.restaurantId);
    if (s.loyaltyMode === "tiers") throw new DomainError("Tier perks apply automatically; nothing to redeem", 409);
    if (s.loyaltyMode === "points") {
      if (m.points < s.pointsRewardAt) throw new DomainError("Not enough points yet", 409);
      m.points -= s.pointsRewardAt;
    } else {
      if (m.stamps < s.stampsRequired) throw new DomainError("Card is not full yet", 409);
      m.stamps -= s.stampsRequired;
    }
    m.rewardsRedeemed += 1;
    this.loyaltyTx.push({ memberId, kind: "redeem", at: this.iso() });
    return { ...m };
  }

  async listMembers(restaurantId: string, limit = 100) {
    return this.members.filter((m) => m.restaurantId === restaurantId)
      .sort((a, b) => (b.lastStampAt ?? b.createdAt).localeCompare(a.lastStampAt ?? a.createdAt))
      .slice(0, limit).map((m) => ({ ...m }));
  }

  async ownerStats(restaurantId: string): Promise<OwnerStats> {
    const ids = new Set(this.members.filter((m) => m.restaurantId === restaurantId).map((m) => m.id));
    const since = this.now().getTime() - 30 * 86_400_000;
    const tx = this.loyaltyTx.filter((t) => ids.has(t.memberId));
    return {
      loyaltyMembers: ids.size,
      visitsLast30d: tx.filter((t) => t.kind === "visit" && new Date(t.at).getTime() >= since).length,
      rewardsRedeemed: tx.filter((t) => t.kind === "redeem").length,
      scansNfc: this.scans.filter((x) => x.restaurantId === restaurantId && x.source === "nfc").length,
      scansQr: this.scans.filter((x) => x.restaurantId === restaurantId && x.source === "qr").length,
      feedbackCount: this.feedback.filter((f) => f.restaurantId === restaurantId).length,
    };
  }

  async addFeedback(restaurantId: string, input: FeedbackInput) {
    this.feedback.push({
      id: randomUUID(), restaurantId, tableNumber: input.tableId ? this.table(input.tableId).number : null,
      rating: input.rating, category: input.category, message: input.message, createdAt: this.iso(),
    });
  }

  async listFeedback(restaurantId: string, limit = 50) {
    return this.feedback.filter((f) => f.restaurantId === restaurantId).slice(-limit).reverse()
      .map((f) => { const out: Partial<typeof f> = { ...f }; delete out.restaurantId; return out as Omit<typeof f, "restaurantId">; });
  }

  async recordScan(restaurantId: string, _tableId: string, source: ScanSource) {
    this.scans.push({ restaurantId, source, at: this.iso() });
  }

  // ── Phase 3: online payments (same rules as start_payment / settle_payment in 0005) ──

  private sessionOrders(sessionId: string) {
    return this.orders.filter((o) => o.sessionId === sessionId);
  }

  async getTableById(tableId: string) {
    const t = this.tables.find((x) => x.id === tableId);
    return t ? { ...t } : null;
  }

  async getBill(tableId: string) {
    this.table(tableId);
    const s = this.openSessionOf(tableId);
    if (!s) return computeBill(null, [], null);
    const pending = this.payments.find((p) => p.sessionId === s.id && p.status === "pending") ?? null;
    return structuredClone(computeBill(s.id, this.sessionOrders(s.id), pending));
  }

  async startPayment(input: StartPaymentInput) {
    const t = this.table(input.tableId);
    const s = this.openSessionOf(input.tableId);
    if (!s) throw new DomainError("This table has no open bill", 404);
    for (const p of this.payments.filter((x) => x.sessionId === s.id && x.status === "pending")) {
      for (const o of this.sessionOrders(s.id)) if (p.orderIds.includes(o.id) && o.paymentStatus === "pending") o.paymentStatus = "unpaid";
      p.status = "cancelled";
      p.failureReason = "Replaced by a newer attempt";
    }
    const due = billableOrders(this.sessionOrders(s.id)).sort((a, b) => a.orderNumber - b.orderNumber);
    const amount = Math.round(due.reduce((n, o) => n + o.total, 0) * 100) / 100;
    if (amount <= 0) throw new DomainError("Nothing to pay yet. Orders can be paid once staff approve them.", 409);
    if (this.payments.some((p) => p.ref === input.ref)) throw new DomainError("That already exists", 409);
    for (const o of due) o.paymentStatus = "pending";
    const p: Payment = {
      id: randomUUID(), ref: input.ref, restaurantId: t.restaurantId, sessionId: s.id, tableId: t.id, method: input.method,
      gateway: input.gateway, mode: input.mode, status: "pending", amount, orderIds: due.map((o) => o.id),
      gatewayTxnId: null, failureReason: null, createdAt: this.iso(), paidAt: null,
    };
    this.payments.push(p);
    return structuredClone(p);
  }

  async getPayment(ref: string) {
    const p = this.payments.find((x) => x.ref === ref);
    return p ? structuredClone(p) : null;
  }

  async settlePayment(ref: string, outcome: PaymentOutcome) {
    const p = this.payments.find((x) => x.ref === ref);
    if (!p) throw new DomainError("Unknown payment", 404);
    const orders = this.orders.filter((o) => p.orderIds.includes(o.id));
    const release = () => { for (const o of orders) if (o.paymentStatus === "pending") o.paymentStatus = "unpaid"; };
    let changed = false;
    if (p.status !== "paid" && outcome.status !== "pending") {
      if (outcome.status === "paid") {
        if (outcome.amount != null && Math.round(outcome.amount * 100) !== Math.round(p.amount * 100)) {
          p.status = "failed";
          p.failureReason = `Amount mismatch: gateway ${outcome.amount}, bill ${p.amount}. Check before refunding.`;
          release();
        } else {
          p.failureReason = orders.some((o) => o.paymentStatus === "paid")
            ? "Some orders were already paid by another payment. Refund the difference." : null;
          p.status = "paid";
          p.paidAt = this.iso();
          for (const o of orders) o.paymentStatus = "paid";
        }
        p.gatewayTxnId = outcome.gatewayTxnId ?? p.gatewayTxnId;
        changed = true;
      } else if (p.status === "pending") {
        p.status = outcome.status;
        p.failureReason = outcome.reason?.slice(0, 300) ?? null;
        p.gatewayTxnId = outcome.gatewayTxnId ?? p.gatewayTxnId;
        release();
        changed = true;
      }
    }
    return { payment: structuredClone(p), changed };
  }

  async logPaymentEvent(e: PaymentEventInput) {
    const key = `${e.gateway}:${e.eventKey}`;
    if (this.paymentEvents.has(key)) return false;
    this.paymentEvents.add(key);
    return true;
  }

  async listPayments(restaurantId: string, limit = 50) {
    return structuredClone(this.payments.filter((p) => p.restaurantId === restaurantId).slice(-limit).reverse());
  }

  async listStalePayments(olderThanMs: number, limit = 50) {
    const cutoff = this.now().getTime() - olderThanMs;
    return structuredClone(this.payments.filter((p) => p.status === "pending" && Date.parse(p.createdAt) <= cutoff).slice(0, limit));
  }

  async getPaymentAccount(restaurantId: string, gateway: Gateway) {
    const a = this.paymentAccounts.find((x) => x.restaurantId === restaurantId && x.gateway === gateway);
    return a ? { mode: a.mode, credentialsEnc: a.credentialsEnc } : null;
  }

  async savePaymentAccount(restaurantId: string, gateway: Gateway, mode: GatewayMode, credentialsEnc: string | null) {
    this.paymentAccounts = this.paymentAccounts.filter((x) => !(x.restaurantId === restaurantId && x.gateway === gateway));
    if (credentialsEnc) this.paymentAccounts.push({ restaurantId, gateway, mode, credentialsEnc, updatedAt: this.iso() });
  }

  async listPaymentAccounts(restaurantId: string) {
    return this.paymentAccounts.filter((x) => x.restaurantId === restaurantId)
      .map(({ gateway, mode, credentialsEnc, updatedAt }) => ({ gateway, mode, credentialsEnc, updatedAt }));
  }
}
