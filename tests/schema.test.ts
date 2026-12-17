import { describe, it, expect, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./helpers/db";
import { menuItems, tables, uid } from "@/lib/data/seed";

const T1 = tables[0].id;
const T2 = tables[1].id;
const item = (name: string) => menuItems.find((m) => m.name === name)!;
const KARAHI = item("Chicken Karahi (Half)");
const NAAN = item("Roghni Naan");
const LASSI = item("Sweet Lassi");

let db: PGlite;
beforeEach(async () => {
  db = await freshDb();
});

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const tableStatus = async (id: string) =>
  (await one<{ status: string }>("select status from dining_tables where id = $1", [id])).status;
const placeOrder = async (tableId: string, items: object[], notes?: string) =>
  (await one<{ id: string }>("select place_order($1, $2::jsonb, $3) as id", [tableId, JSON.stringify(items), notes ?? null])).id;

describe("schema & seed", () => {
  it("loads the demo restaurant", async () => {
    const counts = await one<{ items: number; tables: number; stations: number }>(`
      select (select count(*) from menu_items)::int as items,
             (select count(*) from dining_tables)::int as tables,
             (select count(*) from kitchen_stations)::int as stations`);
    expect(counts).toEqual({ items: menuItems.length, tables: tables.length, stations: 4 });
  });

  it("rejects unknown allergens and negative prices", async () => {
    await expect(db.query(`update menu_items set allergens = '{gluten,unicorn}' where id = $1`, [NAAN.id]))
      .rejects.toThrow(/check/);
    await expect(db.query(`update menu_items set price = -1 where id = $1`, [NAAN.id])).rejects.toThrow(/check/);
  });

  it("allows only one open session per table", async () => {
    await db.query("insert into table_sessions (table_id) values ($1)", [T1]);
    await expect(db.query("insert into table_sessions (table_id) values ($1)", [T1])).rejects.toThrow(/unique/);
    const a = await one<{ id: string }>("select open_table_session($1) as id", [T1]);
    const b = await one<{ id: string }>("select open_table_session($1) as id", [T1]);
    expect(a.id).toBe(b.id);
  });
});

describe("order workflow", () => {
  it("prices orders from the menu, not the client, and numbers them", async () => {
    const id = await placeOrder(T1, [
      { menu_item_id: KARAHI.id, quantity: 1, price: 1 },
      { menu_item_id: NAAN.id, quantity: 4, notes: "extra butter" },
    ]);
    const o = await one<{ subtotal: string; tax: string; total: string; order_number: number; status: string }>(
      "select subtotal, tax, total, order_number, status from orders where id = $1", [id]);
    const subtotal = KARAHI.price + NAAN.price * 4;
    expect(Number(o.subtotal)).toBe(subtotal);
    expect(Number(o.tax)).toBe(Math.round(subtotal * 0.16 * 100) / 100);
    expect(Number(o.total)).toBe(Number(o.subtotal) + Number(o.tax));
    expect(o.order_number).toBe(1);
    expect(o.status).toBe("awaiting_approval");

    const second = await placeOrder(T2, [{ menu_item_id: LASSI.id, quantity: 1 }]);
    expect((await one<{ n: number }>("select order_number as n from orders where id = $1", [second])).n).toBe(2);
  });

  it("rejects empty orders, bad quantities, sold-out and foreign items", async () => {
    await expect(placeOrder(T1, [])).rejects.toThrow(/at least one item/);
    await expect(placeOrder(T1, [{ menu_item_id: NAAN.id, quantity: 0 }])).rejects.toThrow(/check/);
    await expect(placeOrder(T1, [{ menu_item_id: uid("f", 9), quantity: 1 }])).rejects.toThrow(/not found/);
    await db.query("update menu_items set is_available = false where id = $1", [NAAN.id]);
    await expect(placeOrder(T1, [{ menu_item_id: NAAN.id, quantity: 1 }])).rejects.toThrow(/sold out/);
    // Nothing half-written.
    expect((await one<{ n: number }>("select count(*)::int as n from orders")).n).toBe(0);
  });

  it("walks an order through approval, kitchen and service, updating the table", async () => {
    expect(await tableStatus(T1)).toBe("available");
    await db.query("select open_table_session($1)", [T1]);
    expect(await tableStatus(T1)).toBe("ordering");

    const id = await placeOrder(T1, [{ menu_item_id: KARAHI.id, quantity: 1 }, { menu_item_id: LASSI.id, quantity: 2 }]);
    expect(await tableStatus(T1)).toBe("waiting_for_food");

    const items = (await db.query<{ id: string; name_snapshot: string }>(
      "select id, name_snapshot from order_items where order_id = $1 order by name_snapshot", [id])).rows;
    // Kitchen can't touch it before staff approve.
    await expect(db.query("select advance_item($1, 'cooking')", [items[0].id])).rejects.toThrow(/not in the kitchen/);

    await db.query("select approve_order($1, null, 20)", [id]);
    await expect(db.query("select approve_order($1)", [id])).rejects.toThrow(/not awaiting approval/);
    const approved = await one<{ status: string; eta_at: string | null }>("select status, eta_at from orders where id = $1", [id]);
    expect(approved.status).toBe("sent_to_kitchen");
    expect(approved.eta_at).not.toBeNull();

    const [karahi, lassi] = items;
    await db.query("select advance_item($1, 'cooking')", [karahi.id]);
    expect((await one<{ status: string }>("select status from orders where id = $1", [id])).status).toBe("cooking");
    await expect(db.query("select advance_item($1, 'served')", [karahi.id])).rejects.toThrow(/Cannot move/);

    await db.query("select advance_item($1, 'ready')", [lassi.id]); // drinks skip "cooking"
    await db.query("select advance_item($1, 'ready')", [karahi.id]);
    expect((await one<{ status: string }>("select status from orders where id = $1", [id])).status).toBe("ready");

    await db.query("select advance_item($1, 'served')", [karahi.id]);
    await db.query("select advance_item($1, 'served')", [lassi.id]);
    expect((await one<{ status: string }>("select status from orders where id = $1", [id])).status).toBe("served");
    expect(await tableStatus(T1)).toBe("eating");

    await db.query("select close_table_session($1)", [T1]);
    expect(await tableStatus(T1)).toBe("available");
  });

  it("cancels only orders that haven't started cooking", async () => {
    const a = await placeOrder(T1, [{ menu_item_id: NAAN.id, quantity: 1 }]);
    await db.query("select cancel_order($1)", [a]);
    expect((await one<{ total: string; status: string }>("select status, total from orders where id = $1", [a])))
      .toMatchObject({ status: "cancelled", total: "0.00" });

    const b = await placeOrder(T1, [{ menu_item_id: NAAN.id, quantity: 1 }]);
    await db.query("select approve_order($1)", [b]);
    const itemId = (await one<{ id: string }>("select id from order_items where order_id = $1", [b])).id;
    await db.query("select advance_item($1, 'cooking')", [itemId]);
    await expect(db.query("select cancel_order($1)", [b])).rejects.toThrow(/not cooking yet/);
  });
});

describe("waiter calls", () => {
  it("dedupes repeat taps, tracks response time and drives table status", async () => {
    const a = (await one<{ id: string }>("select create_waiter_call($1, 'water') as id", [T1])).id;
    const b = (await one<{ id: string }>("select create_waiter_call($1, 'water') as id", [T1])).id;
    expect(a).toBe(b);
    expect(await tableStatus(T1)).toBe("needs_help");

    await db.query("select create_waiter_call($1, 'bill')", [T1]);
    expect(await tableStatus(T1)).toBe("bill_requested");

    await db.query("select update_waiter_call($1, 'acknowledged')", [a]);
    const acked = await one<{ response_seconds: number }>("select response_seconds from waiter_calls where id = $1", [a]);
    expect(acked.response_seconds).toBeGreaterThanOrEqual(0);
    await expect(db.query("select update_waiter_call($1, 'acknowledged')", [a])).rejects.toThrow(/already handled/);

    await db.query("select close_table_session($1)", [T1]);
    expect(await tableStatus(T1)).toBe("available");
    expect((await one<{ n: number }>("select count(*)::int as n from waiter_calls where status <> 'resolved'")).n).toBe(0);
  });
});

describe("reviews, vouchers and loyalty", () => {
  it("opens a recovery case for 1-2 star reviews only", async () => {
    const s1 = (await one<{ id: string }>("select open_table_session($1) as id", [T1])).id;
    const s2 = (await one<{ id: string }>("select open_table_session($1) as id", [T2])).id;
    const rid = uid("a", 1);
    await db.query("insert into reviews (restaurant_id, session_id, table_id, rating) values ($1,$2,$3,2)", [rid, s1, T1]);
    await db.query("insert into reviews (restaurant_id, session_id, table_id, rating) values ($1,$2,$3,5)", [rid, s2, T2]);
    expect((await one<{ n: number }>("select count(*)::int as n from review_recoveries")).n).toBe(1);
    await expect(db.query("insert into reviews (restaurant_id, session_id, table_id, rating) values ($1,$2,$3,6)", [rid, s1, T1]))
      .rejects.toThrow();
  });

  it("requires exactly one kind of voucher discount", async () => {
    const rid = uid("a", 1);
    await expect(db.query(
      "insert into vouchers (restaurant_id, code, percent_off, amount_off, reason, expires_at) values ($1,'SORRY-10',10,500,'x', now())", [rid],
    )).rejects.toThrow(/check/);
  });

  it("never lets a loyalty balance go negative", async () => {
    const acc = (await one<{ id: string }>(
      "insert into loyalty_accounts (restaurant_id, phone) values ($1, '+923001234567') returning id", [uid("a", 1)])).id;
    await db.query("insert into loyalty_points (account_id, points, reason) values ($1, 120, 'order')", [acc]);
    await db.query("insert into loyalty_points (account_id, points, reason) values ($1, -100, 'redeem')", [acc]);
    await expect(db.query("insert into loyalty_points (account_id, points, reason) values ($1, -50, 'redeem')", [acc]))
      .rejects.toThrow(/Insufficient/);
    expect((await one<{ balance: number }>("select balance from loyalty_balances where account_id = $1", [acc])).balance).toBe(20);
  });
});

describe("security", () => {
  it("enables row level security on every table", async () => {
    const off = await db.query<{ relname: string }>(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect(off.rows.map((r) => r.relname)).toEqual([]);
  });

  it("stops browser roles from calling workflow functions", async () => {
    const r = await one<{ anon: boolean; service: boolean }>(`
      select has_function_privilege('anon', 'place_order(uuid, jsonb, text, boolean)', 'execute') as anon,
             has_function_privilege('service_role', 'place_order(uuid, jsonb, text, boolean)', 'execute') as service`);
    expect(r).toEqual({ anon: false, service: true });
  });
});
