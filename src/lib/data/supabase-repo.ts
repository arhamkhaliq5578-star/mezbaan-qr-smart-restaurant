import "server-only";
import { createClient, type PostgrestError, type SupabaseClient } from "@supabase/supabase-js";
import type {
  CartLine, DiningTable, GuestView, ItemStatus, Menu, MenuItem, Order, StaffView, WaiterCall,
  WaiterCallStatus, WaiterCallType,
} from "@/lib/domain/types";
import type { Feedback, LoyaltyMember, OwnerStats, PlatformRestaurant, RestaurantSettings } from "@/lib/domain/settings";
import { hashPin } from "@/lib/server/pin";
import {
  DomainError, type CategoryInput, type FeedbackInput, type LoyaltySource, type MenuItemInput, type NewRestaurant,
  type Repo, type RestaurantAccount, type RestaurantPatch, type ScanSource, type SettingsPatch,
} from "./repo";
import type { PaymentEventInput, PaymentOutcome, StartPaymentInput } from "./repo";
import { computeBill } from "@/lib/payments/bill";
import type { Gateway, GatewayMode, Payment } from "@/lib/payments/types";

/* eslint-disable @typescript-eslint/no-explicit-any -- rows come from PostgREST */

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

function fail(error: PostgrestError | null): void {
  if (!error) return;
  // Map Postgres error codes raised by the workflow functions to HTTP statuses.
  if (error.code === "P0002") throw new DomainError(error.message, 404);
  if (error.code === "23514") throw new DomainError(error.message, 409);
  if (error.code === "22P02") throw new DomainError("Invalid id", 400);
  if (error.code === "23505") throw new DomainError("That already exists", 409);
  if (error.code === "23503") throw new DomainError("It's still in use, so it can't be deleted", 409);
  throw new Error(`Supabase: ${error.message}`);
}

function mapTable(r: any): DiningTable {
  return {
    id: r.id, restaurantId: r.restaurant_id, number: r.number, label: r.label, seats: r.seats, zone: r.zone, posX: r.pos_x, posY: r.pos_y,
    shape: r.shape, qrToken: r.qr_token, status: r.status,
  };
}

function mapOrder(r: any): Order {
  return {
    id: r.id,
    tableId: r.table_id,
    tableNumber: r.dining_tables?.number ?? 0,
    sessionId: r.session_id,
    orderNumber: r.order_number,
    status: r.status,
    notes: r.notes,
    subtotal: num(r.subtotal),
    tax: num(r.tax),
    serviceCharge: num(r.service_charge),
    total: num(r.total),
    etaAt: r.eta_at,
    approvedAt: r.approved_at,
    createdAt: r.created_at,
    paymentStatus: r.payment_status ?? "unpaid",
    items: (r.order_items ?? [])
      .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
      .map((i: any) => ({
        id: i.id, orderId: i.order_id, menuItemId: i.menu_item_id, stationId: i.station_id, name: i.name_snapshot,
        unitPrice: num(i.unit_price), quantity: i.quantity, notes: i.notes, status: i.status,
        prepMinutes: i.menu_items?.prep_minutes ?? 10, startedAt: i.started_at, readyAt: i.ready_at, servedAt: i.served_at,
      })),
  };
}

function mapCall(r: any): WaiterCall {
  return {
    id: r.id, tableId: r.table_id, tableNumber: r.dining_tables?.number ?? 0, type: r.type, note: r.note,
    status: r.status, createdAt: r.created_at, acknowledgedAt: r.acknowledged_at, resolvedAt: r.resolved_at,
  };
}

const ORDER_SELECT = "*, dining_tables(number), order_items(*, menu_items(prep_minutes))";
const CALL_SELECT = "*, dining_tables(number)";

export class SupabaseRepo implements Repo {
  readonly kind = "supabase" as const;
  private db: SupabaseClient;
  private rid: string | null = null;

  constructor(url: string, serviceKey: string, private slug: string) {
    this.db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async restaurantId() {
    if (this.rid) return this.rid;
    const { data, error } = await this.db.from("restaurants").select("id").eq("slug", this.slug).single();
    fail(error);
    this.rid = data!.id as string;
    return this.rid;
  }

  async getMenu(restaurantId?: string): Promise<Menu> {
    const rid = restaurantId ?? (await this.restaurantId());
    const [r, s, c, m, combos] = await Promise.all([
      this.db.from("restaurants").select("*").eq("id", rid).single(),
      this.db.from("kitchen_stations").select("*").eq("restaurant_id", rid).order("name"),
      this.db.from("menu_categories").select("*").eq("restaurant_id", rid).order("sort_order"),
      this.db.from("menu_items").select("*").eq("restaurant_id", rid).order("sort_order"),
      this.db.from("combo_components").select("combo_item_id, quantity, component:menu_items!component_item_id(name)"),
    ]);
    [r, s, c, m, combos].forEach((x) => fail(x.error));
    const rr = r.data as any;
    return {
      restaurant: {
        id: rr.id, name: rr.name, slug: rr.slug, currency: rr.currency, taxRate: num(rr.tax_rate),
        serviceRate: num(rr.service_rate), wifiSsid: rr.wifi_ssid, wifiPassword: rr.wifi_password,
      },
      stations: (s.data as any[]).map((x) => ({
        id: x.id, code: x.code, name: x.name, parallelCapacity: x.parallel_capacity, color: x.color,
      })),
      categories: (c.data as any[]).map((x) => ({ id: x.id, name: x.name, nameUr: x.name_ur, sortOrder: x.sort_order })),
      items: (m.data as any[]).map((x): MenuItem => {
        const parts = (combos.data as any[]).filter((p) => p.combo_item_id === x.id);
        return {
          id: x.id, categoryId: x.category_id, stationId: x.station_id, name: x.name, nameUr: x.name_ur,
          description: x.description, imageUrl: x.image_url, price: num(x.price), portion: x.portion, serves: x.serves,
          spice: x.spice, allergens: x.allergens, dietaryTags: x.dietary_tags, prepMinutes: x.prep_minutes,
          isAvailable: x.is_available, isCombo: x.is_combo, upsellTags: x.upsell_tags,
          comboComponents: parts.length ? parts.map((p) => ({ name: p.component.name, quantity: p.quantity })) : undefined,
        };
      }),
    };
  }

  async findTable(number: number, token: string) {
    // qr_token is unique across all restaurants, so the token identifies the restaurant too.
    const { data, error } = await this.db.from("dining_tables").select("*")
      .eq("number", number).eq("qr_token", token).maybeSingle();
    fail(error);
    return data ? mapTable(data) : null;
  }

  async openSession(tableId: string) {
    const { data, error } = await this.db.rpc("open_table_session", { p_table_id: tableId });
    fail(error);
    return data as string;
  }

  async getGuestView(tableId: string): Promise<GuestView> {
    const [t, s, calls] = await Promise.all([
      this.db.from("dining_tables").select("*").eq("id", tableId).single(),
      this.db.from("table_sessions").select("id").eq("table_id", tableId).is("closed_at", null).maybeSingle(),
      this.db.from("waiter_calls").select(CALL_SELECT).eq("table_id", tableId).neq("status", "resolved"),
    ]);
    [t, s, calls].forEach((x) => fail(x.error));
    const sessionId = (s.data as any)?.id ?? null;
    let orders: Order[] = [];
    if (sessionId) {
      const o = await this.db.from("orders").select(ORDER_SELECT).eq("session_id", sessionId).order("created_at");
      fail(o.error);
      orders = (o.data as any[]).map(mapOrder);
    }
    const table = mapTable(t.data);
    return {
      table: { id: table.id, number: table.number, label: table.label, zone: table.zone, seats: table.seats, status: table.status },
      sessionId,
      orders,
      calls: (calls.data as any[]).map(mapCall),
      serverTime: new Date().toISOString(),
    };
  }

  async getStaffView(restaurantId?: string): Promise<StaffView> {
    const rid = restaurantId ?? (await this.restaurantId());
    const menu = await this.getMenu(rid);
    const [t, calls] = await Promise.all([
      this.db.from("dining_tables").select("*").eq("restaurant_id", rid).order("number"),
      this.db.from("waiter_calls").select(CALL_SELECT).eq("restaurant_id", rid).neq("status", "resolved").order("created_at"),
    ]);
    [t, calls].forEach((x) => fail(x.error));
    const s = await this.db.from("table_sessions").select("id, table_id, opened_at")
      .in("table_id", (t.data as any[]).map((r) => r.id)).is("closed_at", null);
    fail(s.error);
    const sessions = s.data as any[];
    let orders: Order[] = [];
    if (sessions.length) {
      const o = await this.db.from("orders").select(ORDER_SELECT)
        .in("session_id", sessions.map((x) => x.id)).order("created_at");
      fail(o.error);
      orders = (o.data as any[]).map(mapOrder);
    }
    return {
      restaurant: menu.restaurant,
      stations: menu.stations,
      tables: (t.data as any[]).map((r) => ({
        ...mapTable(r),
        sessionOpenedAt: sessions.find((x) => x.table_id === r.id)?.opened_at ?? null,
      })),
      orders,
      calls: (calls.data as any[]).map(mapCall),
      serverTime: new Date().toISOString(),
    };
  }

  async placeOrder(tableId: string, lines: CartLine[], notes?: string) {
    const { data, error } = await this.db.rpc("place_order", {
      p_table_id: tableId,
      p_items: lines.map((l) => ({ menu_item_id: l.menuItemId, quantity: l.quantity, notes: l.notes ?? null })),
      p_notes: notes ?? null,
      p_placed_via_ai: false,
    });
    fail(error);
    return { orderId: data as string };
  }

  async approveOrder(orderId: string, etaMinutes: number) {
    fail((await this.db.rpc("approve_order", { p_order_id: orderId, p_eta_minutes: etaMinutes })).error);
  }

  async cancelOrder(orderId: string) {
    fail((await this.db.rpc("cancel_order", { p_order_id: orderId })).error);
  }

  async advanceItem(itemId: string, to: ItemStatus) {
    fail((await this.db.rpc("advance_item", { p_item_id: itemId, p_to: to })).error);
  }

  async createCall(tableId: string, type: WaiterCallType, note?: string) {
    const { data, error } = await this.db.rpc("create_waiter_call", { p_table_id: tableId, p_type: type, p_note: note ?? null });
    fail(error);
    return { callId: data as string };
  }

  async updateCall(callId: string, status: Exclude<WaiterCallStatus, "open">) {
    fail((await this.db.rpc("update_waiter_call", { p_call_id: callId, p_status: status })).error);
  }

  async closeTable(tableId: string) {
    fail((await this.db.rpc("close_table_session", { p_table_id: tableId })).error);
  }

  async tableOf(ref: { orderId?: string; itemId?: string; callId?: string }) {
    if (ref.orderId) {
      const { data } = await this.db.from("orders").select("table_id").eq("id", ref.orderId).maybeSingle();
      return (data as any)?.table_id ?? null;
    }
    if (ref.itemId) {
      const { data } = await this.db.from("order_items").select("orders(table_id)").eq("id", ref.itemId).maybeSingle();
      return (data as any)?.orders?.table_id ?? null;
    }
    if (ref.callId) {
      const { data } = await this.db.from("waiter_calls").select("table_id").eq("id", ref.callId).maybeSingle();
      return (data as any)?.table_id ?? null;
    }
    return null;
  }

  // ════════════════════════════ Phase 2 ════════════════════════════

  async listRestaurants(): Promise<PlatformRestaurant[]> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [r, t, sessions, members, orders, scans] = await Promise.all([
      this.db.from("restaurants").select("id, name, slug, status, plan, owner_email, owner_pin_hash, allowed_modules, created_at").order("created_at"),
      this.db.from("dining_tables").select("id, restaurant_id"),
      this.db.from("table_sessions").select("table_id").is("closed_at", null),
      this.db.from("loyalty_members").select("restaurant_id"),
      this.db.from("orders").select("restaurant_id").gte("created_at", today.toISOString()),
      this.db.from("table_scans").select("restaurant_id, source"),
    ]);
    [r, t, sessions, members, orders, scans].forEach((x) => fail(x.error));
    const open = new Set((sessions.data as any[]).map((x) => x.table_id));
    const count = (rows: any[], rid: string, extra: (x: any) => boolean = () => true) =>
      rows.filter((x) => x.restaurant_id === rid && extra(x)).length;
    return (r.data as any[]).map((x) => ({
      id: x.id, name: x.name, slug: x.slug, status: x.status, plan: x.plan, ownerEmail: x.owner_email,
      hasOwnerPin: !!x.owner_pin_hash, allowedModules: x.allowed_modules, createdAt: x.created_at,
      stats: {
        tables: count(t.data as any[], x.id),
        activeTables: count(t.data as any[], x.id, (tb) => open.has(tb.id)),
        loyaltyMembers: count(members.data as any[], x.id),
        ordersToday: count(orders.data as any[], x.id),
        scansNfc: count(scans.data as any[], x.id, (s) => s.source === "nfc"),
        scansQr: count(scans.data as any[], x.id, (s) => s.source === "qr"),
      },
    }));
  }

  private mapAccount(x: any): RestaurantAccount {
    return {
      id: x.id, name: x.name, slug: x.slug, status: x.status, plan: x.plan, ownerEmail: x.owner_email,
      ownerPinHash: x.owner_pin_hash, allowedModules: x.allowed_modules,
    };
  }

  async getAccount(id: string) {
    const { data, error } = await this.db.from("restaurants").select("*").eq("id", id).maybeSingle();
    fail(error);
    return data ? this.mapAccount(data) : null;
  }

  async findAccountBySlug(slug: string) {
    const { data, error } = await this.db.from("restaurants").select("*").eq("slug", slug).maybeSingle();
    fail(error);
    return data ? this.mapAccount(data) : null;
  }

  async createRestaurant(input: NewRestaurant) {
    const { data, error } = await this.db.from("restaurants").insert({
      name: input.name, slug: input.slug, owner_email: input.ownerEmail ?? null, plan: input.plan,
      allowed_modules: input.allowedModules, owner_pin_hash: input.ownerPin ? hashPin(input.ownerPin) : null,
    }).select("id").single();
    fail(error);
    const id = (data as any).id as string;
    const stations = [
      ["tandoor", "Tandoor", "#ea580c"], ["curry", "Curry & Karahi", "#dc2626"],
      ["grill", "BBQ Grill", "#b45309"], ["drinks", "Drinks & Desserts", "#0891b2"],
    ].map(([code, name, color]) => ({ restaurant_id: id, code, name, color }));
    fail((await this.db.from("kitchen_stations").insert(stations)).error);
    if (input.tableCount > 0) {
      const tables = Array.from({ length: input.tableCount }, (_, i) => ({
        restaurant_id: id, number: i + 1, pos_x: i % 4, pos_y: Math.floor(i / 4),
      }));
      fail((await this.db.from("dining_tables").insert(tables)).error);
    }
    return { id };
  }

  async updateRestaurant(id: string, patch: RestaurantPatch) {
    const row: Record<string, unknown> = {};
    if (patch.name) row.name = patch.name;
    if (patch.status) row.status = patch.status;
    if (patch.plan) row.plan = patch.plan;
    if (patch.ownerEmail !== undefined) row.owner_email = patch.ownerEmail ?? null;
    if (patch.allowedModules) row.allowed_modules = patch.allowedModules;
    if (patch.ownerPin) row.owner_pin_hash = hashPin(patch.ownerPin);
    if (Object.keys(row).length) fail((await this.db.from("restaurants").update(row).eq("id", id)).error);
  }

  async restaurantOfTable(tableId: string) {
    const { data } = await this.db.from("dining_tables").select("restaurant_id").eq("id", tableId).maybeSingle();
    return (data as any)?.restaurant_id ?? null;
  }

  async getSettings(restaurantId: string): Promise<RestaurantSettings> {
    const { data, error } = await this.db.from("restaurant_settings").select("*").eq("restaurant_id", restaurantId).maybeSingle();
    fail(error);
    if (!data) throw new DomainError("Unknown restaurant", 404);
    return settingsFromRow(data);
  }

  async updateSettings(restaurantId: string, patch: SettingsPatch) {
    const current = await this.getSettings(restaurantId);
    const next: RestaurantSettings = { ...current, ...patch, features: { ...current.features, ...patch.features } };
    const { error } = await this.db.from("restaurant_settings").update(settingsToRow(next)).eq("restaurant_id", restaurantId);
    if (error?.code === "23514") throw new DomainError("Some settings are invalid. Check the geofence location and tier numbers.", 400);
    fail(error);
    // Keep the Phase 1 Wi-Fi columns in sync.
    fail((await this.db.from("restaurants").update({ wifi_ssid: next.wifiSsid, wifi_password: next.wifiPassword }).eq("id", restaurantId)).error);
    return next;
  }

  async saveCategory(restaurantId: string, input: CategoryInput) {
    const row = { restaurant_id: restaurantId, name: input.name, name_ur: input.nameUr ?? null, ...(input.sortOrder !== undefined ? { sort_order: input.sortOrder } : {}) };
    const q = input.id
      ? this.db.from("menu_categories").update(row).eq("id", input.id).eq("restaurant_id", restaurantId).select("id").single()
      : this.db.from("menu_categories").insert(row).select("id").single();
    const { data, error } = await q;
    fail(error);
    return { id: (data as any).id };
  }

  async deleteCategory(restaurantId: string, id: string) {
    const { error } = await this.db.from("menu_categories").delete().eq("id", id).eq("restaurant_id", restaurantId);
    if (error?.code === "23503") throw new DomainError("Move or delete this category's dishes first", 409);
    fail(error);
  }

  async saveMenuItem(restaurantId: string, input: MenuItemInput) {
    const row = {
      restaurant_id: restaurantId, category_id: input.categoryId, station_id: input.stationId, name: input.name,
      name_ur: input.nameUr ?? null, description: input.description, image_url: input.imageUrl ?? null, price: input.price,
      portion: input.portion ?? null, serves: input.serves, spice: input.spice, allergens: input.allergens,
      dietary_tags: input.dietaryTags, prep_minutes: input.prepMinutes, is_available: input.isAvailable,
    };
    const q = input.id
      ? this.db.from("menu_items").update(row).eq("id", input.id).eq("restaurant_id", restaurantId).select("id").single()
      : this.db.from("menu_items").insert(row).select("id").single();
    const { data, error } = await q;
    fail(error);
    return { id: (data as any).id };
  }

  async deleteMenuItem(restaurantId: string, id: string) {
    const { error } = await this.db.from("menu_items").delete().eq("id", id).eq("restaurant_id", restaurantId);
    if (error?.code === "23503") throw new DomainError("This dish is on past orders. Mark it unavailable instead.", 409);
    fail(error);
  }

  async loyaltySignup(restaurantId: string, phone: string, name: string) {
    const existing = await this.findMember(restaurantId, { phone });
    if (existing) return existing;
    const { data, error } = await this.db.from("loyalty_members").insert({ restaurant_id: restaurantId, phone, name }).select("*").single();
    if (error?.code === "23505") return (await this.findMember(restaurantId, { phone }))!;
    fail(error);
    return mapMember(data);
  }

  async findMember(restaurantId: string, by: { phone?: string; code?: string; id?: string }) {
    let q = this.db.from("loyalty_members").select("*").eq("restaurant_id", restaurantId);
    if (by.id) q = q.eq("id", by.id);
    else if (by.phone) q = q.eq("phone", by.phone);
    else if (by.code) q = q.eq("card_code", by.code.toUpperCase());
    else return null;
    const { data, error } = await q.maybeSingle();
    fail(error);
    return data ? mapMember(data) : null;
  }

  async loyaltyVisit(memberId: string, source: LoyaltySource, tableId?: string | null, spend = 0) {
    const { data, error } = await this.db.rpc("loyalty_add_visit", {
      p_member_id: memberId, p_source: source, p_table_id: tableId ?? null, p_spend: spend,
    });
    fail(error);
    return mapMember(data);
  }

  async loyaltyRedeem(memberId: string) {
    const { data, error } = await this.db.rpc("loyalty_redeem", { p_member_id: memberId });
    fail(error);
    return mapMember(data);
  }

  async listMembers(restaurantId: string, limit = 100) {
    const { data, error } = await this.db.from("loyalty_members").select("*").eq("restaurant_id", restaurantId)
      .order("last_stamp_at", { ascending: false, nullsFirst: false }).limit(limit);
    fail(error);
    return (data as any[]).map(mapMember);
  }

  async ownerStats(restaurantId: string): Promise<OwnerStats> {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const head = { count: "exact" as const, head: true };
    const [members, visits, redeemed, nfc, qr, fb] = await Promise.all([
      this.db.from("loyalty_members").select("id", head).eq("restaurant_id", restaurantId),
      this.db.from("loyalty_transactions").select("id", head).eq("restaurant_id", restaurantId).eq("kind", "visit").gte("created_at", since),
      this.db.from("loyalty_transactions").select("id", head).eq("restaurant_id", restaurantId).eq("kind", "redeem"),
      this.db.from("table_scans").select("id", head).eq("restaurant_id", restaurantId).eq("source", "nfc"),
      this.db.from("table_scans").select("id", head).eq("restaurant_id", restaurantId).eq("source", "qr"),
      this.db.from("anonymous_feedback").select("id", head).eq("restaurant_id", restaurantId),
    ]);
    [members, visits, redeemed, nfc, qr, fb].forEach((x) => fail(x.error));
    return {
      loyaltyMembers: members.count ?? 0, visitsLast30d: visits.count ?? 0, rewardsRedeemed: redeemed.count ?? 0,
      scansNfc: nfc.count ?? 0, scansQr: qr.count ?? 0, feedbackCount: fb.count ?? 0,
    };
  }

  async addFeedback(restaurantId: string, input: FeedbackInput) {
    fail((await this.db.from("anonymous_feedback").insert({
      restaurant_id: restaurantId, table_id: input.tableId, rating: input.rating, category: input.category, message: input.message,
    })).error);
  }

  async listFeedback(restaurantId: string, limit = 50): Promise<Feedback[]> {
    const { data, error } = await this.db.from("anonymous_feedback").select("*, dining_tables(number)")
      .eq("restaurant_id", restaurantId).order("created_at", { ascending: false }).limit(limit);
    fail(error);
    return (data as any[]).map((f) => ({
      id: f.id, tableNumber: f.dining_tables?.number ?? null, rating: f.rating, category: f.category,
      message: f.message, createdAt: f.created_at,
    }));
  }

  async recordScan(restaurantId: string, tableId: string, source: ScanSource) {
    fail((await this.db.from("table_scans").insert({ restaurant_id: restaurantId, table_id: tableId, source })).error);
  }
  // ── Phase 3: online payments (workflow lives in 0005_online_payments.sql) ──

  async getTableById(tableId: string) {
    const { data, error } = await this.db.from("dining_tables").select("*").eq("id", tableId).maybeSingle();
    fail(error);
    return data ? mapTable(data) : null;
  }

  async getBill(tableId: string) {
    const view = await this.getGuestView(tableId);
    if (!view.sessionId) return computeBill(null, [], null);
    const { data, error } = await this.db.from("payments").select("*")
      .eq("session_id", view.sessionId).eq("status", "pending").order("created_at", { ascending: false }).limit(1);
    fail(error);
    return computeBill(view.sessionId, view.orders, data?.[0] ? mapPayment(data[0]) : null);
  }

  async startPayment(input: StartPaymentInput) {
    const { data, error } = await this.db.rpc("start_payment", {
      p_table_id: input.tableId, p_method: input.method, p_gateway: input.gateway, p_mode: input.mode, p_ref: input.ref,
    });
    fail(error);
    return mapPayment(data);
  }

  async getPayment(ref: string) {
    const { data, error } = await this.db.from("payments").select("*").eq("merchant_ref", ref).maybeSingle();
    fail(error);
    return data ? mapPayment(data) : null;
  }

  async settlePayment(ref: string, outcome: PaymentOutcome) {
    const { data, error } = await this.db.rpc("settle_payment", {
      p_ref: ref, p_status: outcome.status, p_gateway_txn: outcome.gatewayTxnId ?? null,
      p_amount: outcome.amount ?? null, p_reason: outcome.reason ?? null,
    });
    fail(error);
    const payment = await this.getPayment(ref);
    if (!payment) throw new DomainError("Unknown payment", 404);
    return { payment, changed: Boolean((data as any)?.changed) };
  }

  async logPaymentEvent(e: PaymentEventInput) {
    const { error } = await this.db.from("payment_events").insert({
      gateway: e.gateway, event_key: e.eventKey.slice(0, 200), merchant_ref: e.ref, signature_ok: e.signatureOk, payload: e.payload,
    });
    if (error?.code === "23505") return false;
    fail(error);
    return true;
  }

  async listPayments(restaurantId: string, limit = 50) {
    const { data, error } = await this.db.from("payments").select("*").eq("restaurant_id", restaurantId)
      .order("created_at", { ascending: false }).limit(limit);
    fail(error);
    return (data as any[]).map(mapPayment);
  }

  async listStalePayments(olderThanMs: number, limit = 50) {
    const { data, error } = await this.db.from("payments").select("*").eq("status", "pending").not("merchant_ref", "is", null)
      .lte("created_at", new Date(Date.now() - olderThanMs).toISOString()).order("created_at").limit(limit);
    fail(error);
    return (data as any[]).map(mapPayment);
  }

  async getPaymentAccount(restaurantId: string, gateway: Gateway) {
    const { data, error } = await this.db.from("restaurant_payment_accounts").select("mode, credentials_enc")
      .eq("restaurant_id", restaurantId).eq("gateway", gateway).maybeSingle();
    fail(error);
    return data ? { mode: data.mode as GatewayMode, credentialsEnc: data.credentials_enc as string } : null;
  }

  async savePaymentAccount(restaurantId: string, gateway: Gateway, mode: GatewayMode, credentialsEnc: string | null) {
    if (!credentialsEnc) {
      fail((await this.db.from("restaurant_payment_accounts").delete().eq("restaurant_id", restaurantId).eq("gateway", gateway)).error);
      return;
    }
    fail((await this.db.from("restaurant_payment_accounts").upsert({
      restaurant_id: restaurantId, gateway, mode, credentials_enc: credentialsEnc, updated_at: new Date().toISOString(),
    })).error);
  }

  async listPaymentAccounts(restaurantId: string) {
    const { data, error } = await this.db.from("restaurant_payment_accounts").select("*").eq("restaurant_id", restaurantId);
    fail(error);
    return (data as any[]).map((r) => ({ gateway: r.gateway as Gateway, mode: r.mode as GatewayMode, credentialsEnc: r.credentials_enc, updatedAt: r.updated_at }));
  }
}

function mapPayment(r: any): Payment {
  return {
    id: r.id, ref: r.merchant_ref ?? r.id, restaurantId: r.restaurant_id, sessionId: r.session_id, tableId: r.table_id,
    method: r.method, gateway: r.provider ?? "demo", mode: r.gateway_mode ?? "demo", status: r.status === "captured" ? "paid" : r.status,
    amount: num(r.amount), orderIds: r.order_ids ?? [], gatewayTxnId: r.provider_ref, failureReason: r.failure_reason,
    createdAt: r.created_at, paidAt: r.captured_at,
  };
}

function mapMember(x: any): LoyaltyMember {
  return {
    id: x.id, restaurantId: x.restaurant_id, phone: x.phone, name: x.name, cardCode: x.card_code, stamps: x.stamps,
    points: x.points, visits: x.visits, rewardsRedeemed: x.rewards_redeemed, lastStampAt: x.last_stamp_at, createdAt: x.created_at,
  };
}

function settingsFromRow(r: any): RestaurantSettings {
  return {
    displayName: r.display_name, tagline: r.tagline, logoUrl: r.logo_url, brandColor: r.brand_color, accentColor: r.accent_color,
    wifiSsid: r.wifi_ssid, wifiPassword: r.wifi_password, googleReviewUrl: r.google_review_url, instagramUrl: r.instagram_url,
    youtubeUrl: r.youtube_url, facebookUrl: r.facebook_url, tiktokUrl: r.tiktok_url,
    features: {
      wifi: r.feature_wifi, loyalty: r.feature_loyalty, games: r.feature_games, callWaiter: r.feature_call_waiter,
      feedback: r.feature_feedback, googleReview: r.feature_google_review, social: r.feature_social,
      onlinePayments: r.feature_online_payments,
    },
    loyaltyMode: r.loyalty_mode, stampsRequired: r.stamps_required, stampReward: r.stamp_reward, pointsPer100: r.points_per_100,
    pointsRewardAt: r.points_reward_at, pointsReward: r.points_reward, tierSilverVisits: r.tier_silver_visits,
    tierGoldVisits: r.tier_gold_visits, tierSilverPerk: r.tier_silver_perk, tierGoldPerk: r.tier_gold_perk,
    stampCooldownHours: r.stamp_cooldown_hours, geofenceEnabled: r.geofence_enabled, geofenceLat: r.geofence_lat,
    geofenceLng: r.geofence_lng, geofenceRadiusM: r.geofence_radius_m, geofenceBypass: r.geofence_bypass,
    payAtCounter: r.pay_at_counter ?? true, paymentMethods: r.payment_methods ?? [], cardGateway: r.card_gateway ?? "jazzcash",
  };
}

function settingsToRow(s: RestaurantSettings) {
  return {
    display_name: s.displayName, tagline: s.tagline, logo_url: s.logoUrl, brand_color: s.brandColor, accent_color: s.accentColor,
    wifi_ssid: s.wifiSsid, wifi_password: s.wifiPassword, google_review_url: s.googleReviewUrl, instagram_url: s.instagramUrl,
    youtube_url: s.youtubeUrl, facebook_url: s.facebookUrl, tiktok_url: s.tiktokUrl,
    feature_wifi: s.features.wifi, feature_loyalty: s.features.loyalty, feature_games: s.features.games,
    feature_call_waiter: s.features.callWaiter, feature_feedback: s.features.feedback,
    feature_google_review: s.features.googleReview, feature_social: s.features.social,
    feature_online_payments: s.features.onlinePayments,
    loyalty_mode: s.loyaltyMode, stamps_required: s.stampsRequired, stamp_reward: s.stampReward, points_per_100: s.pointsPer100,
    points_reward_at: s.pointsRewardAt, points_reward: s.pointsReward, tier_silver_visits: s.tierSilverVisits,
    tier_gold_visits: s.tierGoldVisits, tier_silver_perk: s.tierSilverPerk, tier_gold_perk: s.tierGoldPerk,
    stamp_cooldown_hours: s.stampCooldownHours, geofence_enabled: s.geofenceEnabled, geofence_lat: s.geofenceLat,
    geofence_lng: s.geofenceLng, geofence_radius_m: s.geofenceRadiusM, geofence_bypass: s.geofenceBypass,
    pay_at_counter: s.payAtCounter, payment_methods: s.paymentMethods, card_gateway: s.cardGateway,
  };
}
