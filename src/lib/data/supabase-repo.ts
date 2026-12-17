import "server-only";
import { createClient, type PostgrestError, type SupabaseClient } from "@supabase/supabase-js";
import type {
  CartLine, DiningTable, GuestView, ItemStatus, Menu, MenuItem, Order, StaffView, WaiterCall,
  WaiterCallStatus, WaiterCallType,
} from "@/lib/domain/types";
import { DomainError, type Repo } from "./repo";

/* eslint-disable @typescript-eslint/no-explicit-any -- rows come from PostgREST */

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

function fail(error: PostgrestError | null): void {
  if (!error) return;
  // Map Postgres error codes raised by the workflow functions to HTTP statuses.
  if (error.code === "P0002") throw new DomainError(error.message, 404);
  if (error.code === "23514") throw new DomainError(error.message, 409);
  if (error.code === "22P02") throw new DomainError("Invalid id", 400);
  throw new Error(`Supabase: ${error.message}`);
}

function mapTable(r: any): DiningTable {
  return {
    id: r.id, number: r.number, label: r.label, seats: r.seats, zone: r.zone, posX: r.pos_x, posY: r.pos_y,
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

  async getMenu(): Promise<Menu> {
    const rid = await this.restaurantId();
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
    const rid = await this.restaurantId();
    const { data, error } = await this.db.from("dining_tables").select("*")
      .eq("restaurant_id", rid).eq("number", number).eq("qr_token", token).maybeSingle();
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

  async getStaffView(): Promise<StaffView> {
    const rid = await this.restaurantId();
    const menu = await this.getMenu();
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
}
