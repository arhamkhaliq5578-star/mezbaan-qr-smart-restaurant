import { describe, expect, it } from "vitest";
import { MemoryRepo } from "@/lib/data/memory-repo";
import { menuItems, restaurant, tables, uid } from "@/lib/data/seed";
import { checkGeofence, haversineMeters, parseLocationHeader } from "@/lib/domain/geo";
import { cooldownRemainingMs, maskPhone, normalizePhone, rewardProgress, tierOf } from "@/lib/domain/loyalty";
import { DEFAULT_SETTINGS, effectiveFeatures, toPublicHub } from "@/lib/domain/settings";
import { verifyPin } from "@/lib/server/pin";
import { freshDb } from "./helpers/db";

const RID = restaurant.id;
const SHOP = { lat: 31.5204, lng: 74.3587 }; // Lahore
const fence = { enabled: true, bypass: false, lat: SHOP.lat, lng: SHOP.lng, radiusM: 100 };

describe("geofence distance (Haversine)", () => {
  it("matches known distances", () => {
    expect(haversineMeters(SHOP, SHOP)).toBe(0);
    // 0.001° of latitude ≈ 111 m everywhere.
    expect(haversineMeters(SHOP, { lat: SHOP.lat + 0.001, lng: SHOP.lng })).toBeCloseTo(111.2, 0);
    // Lahore → Karachi ≈ 1,030 km.
    const km = haversineMeters(SHOP, { lat: 24.8607, lng: 67.0011 }) / 1000;
    expect(km).toBeGreaterThan(1020);
    expect(km).toBeLessThan(1040);
  });

  it("allows guests inside the radius and blocks those outside", () => {
    expect(checkGeofence(fence, { lat: SHOP.lat + 0.0005, lng: SHOP.lng })).toMatchObject({ allowed: true, reason: "inside" });
    expect(checkGeofence(fence, { lat: SHOP.lat + 0.002, lng: SHOP.lng })).toMatchObject({ allowed: false, reason: "outside" });
    expect(checkGeofence(fence, null)).toEqual({ allowed: false, reason: "no_location" });
  });

  it("gives up to 50 m of GPS accuracy grace, no more", () => {
    const at130m = { lat: SHOP.lat + 0.00117, lng: SHOP.lng };
    expect(checkGeofence(fence, { ...at130m, accuracy: 40 }).allowed).toBe(true);
    expect(checkGeofence(fence, { ...at130m, accuracy: 5 }).allowed).toBe(false);
    const at200m = { lat: SHOP.lat + 0.0018, lng: SHOP.lng };
    expect(checkGeofence(fence, { ...at200m, accuracy: 900 }).allowed).toBe(false);
  });

  it("is open when switched off, unconfigured or bypassed for testing", () => {
    const far = { lat: 0, lng: 0 };
    expect(checkGeofence({ ...fence, enabled: false }, far).allowed).toBe(true);
    expect(checkGeofence({ ...fence, lat: null }, far).allowed).toBe(true);
    expect(checkGeofence({ ...fence, bypass: true }, far)).toEqual({ allowed: true, reason: "bypass" });
  });

  it("parses the location header defensively", () => {
    expect(parseLocationHeader("31.5,74.3,12")).toEqual({ lat: 31.5, lng: 74.3, accuracy: 12 });
    expect(parseLocationHeader("31.5,74.3")).toEqual({ lat: 31.5, lng: 74.3, accuracy: undefined });
    expect(parseLocationHeader("999,74")).toBeNull();
    expect(parseLocationHeader("abc")).toBeNull();
    expect(parseLocationHeader(null)).toBeNull();
  });
});

describe("phone numbers", () => {
  it("normalises Pakistani formats to one identity", () => {
    for (const p of ["0300 1234567", "+92 300 1234567", "923001234567", "0092-300-1234567", "3001234567"]) {
      expect(normalizePhone(p)).toBe("+923001234567");
    }
    expect(normalizePhone("+44 20 7946 0958")).toBe("+442079460958");
    expect(normalizePhone("12")).toBeNull();
    expect(normalizePhone("0300 12")).toBeNull();
    expect(maskPhone("+923001234567")).toBe("+92 300 ***4567");
  });
});

describe("loyalty duplicate protection", () => {
  it("computes the cooldown window", () => {
    const last = "2026-12-17T10:00:00.000Z";
    const t = new Date(last).getTime();
    expect(cooldownRemainingMs(null, 12, t)).toBe(0);
    expect(cooldownRemainingMs(last, 12, t + 3_600_000)).toBe(11 * 3_600_000);
    expect(cooldownRemainingMs(last, 12, t + 12 * 3_600_000)).toBe(0);
    expect(cooldownRemainingMs(last, 0, t)).toBe(0);
  });

  it("gives one stamp per visit, whether by QR scan or phone, until the cooldown passes", async () => {
    let now = new Date("2026-12-17T12:00:00Z");
    const repo = new MemoryRepo(() => now);
    const m = await repo.loyaltySignup(RID, "+923001234567", "Ayesha");
    expect(m.cardCode).toMatch(/^MZ[0-9A-F]{12}$/);
    expect((await repo.loyaltySignup(RID, "+923001234567", "Someone else")).id).toBe(m.id); // phone is the identity

    await repo.loyaltyVisit(m.id, "staff_scan");
    await expect(repo.loyaltyVisit(m.id, "phone")).rejects.toThrow(/Already stamped/);
    now = new Date("2026-12-17T23:59:00Z"); // 11h59m later
    await expect(repo.loyaltyVisit(m.id, "staff_scan")).rejects.toThrow(/Already stamped/);
    now = new Date("2026-12-18T00:00:00Z"); // exactly 12h later
    const after = await repo.loyaltyVisit(m.id, "phone");
    expect(after).toMatchObject({ stamps: 2, visits: 2 });
  });

  it("redeems a full card and keeps the leftover stamps", async () => {
    let now = new Date("2026-12-01T12:00:00Z");
    const repo = new MemoryRepo(() => now);
    await repo.updateSettings(RID, { stampsRequired: 3, stampCooldownHours: 1 });
    const m = await repo.loyaltySignup(RID, "+923331112222", "Bilal");
    for (let i = 0; i < 4; i++) {
      await repo.loyaltyVisit(m.id, "staff_scan");
      now = new Date(now.getTime() + 2 * 3_600_000);
    }
    expect((await repo.loyaltyRedeem(m.id)).stamps).toBe(1);
    await expect(repo.loyaltyRedeem(m.id)).rejects.toThrow(/not full/);
    expect(await repo.ownerStats(RID)).toMatchObject({ loyaltyMembers: 1, visitsLast30d: 4, rewardsRedeemed: 1 });
  });

  it("earns points on spend and reports tier progress", async () => {
    const repo = new MemoryRepo();
    await repo.updateSettings(RID, { loyaltyMode: "points", pointsPer100: 10 });
    const m = await repo.loyaltySignup(RID, "+923451234567", "Hina");
    expect((await repo.loyaltyVisit(m.id, "phone", null, 2765)).points).toBe(270);
    const s = { ...DEFAULT_SETTINGS, loyaltyMode: "tiers" as const };
    expect(tierOf(4, s)).toBe("member");
    expect(tierOf(5, s)).toBe("silver");
    expect(rewardProgress({ stamps: 0, points: 0, visits: 15 }, s)).toMatchObject({ tier: "gold", ready: true });
  });
});

describe("feature toggles", () => {
  it("only shows features the owner enabled and the platform allows", () => {
    const s = { ...DEFAULT_SETTINGS, wifiSsid: "Guest", googleReviewUrl: "https://g.page/x",
      features: { ...DEFAULT_SETTINGS.features, loyalty: true, games: true, googleReview: true, social: true } };
    const f = effectiveFeatures(s, ["loyalty"]);
    expect(f).toMatchObject({ loyalty: true, games: false, wifi: true, googleReview: true, social: false });
    const hub = toPublicHub(RID, "Mezbaan", s, []);
    expect(hub.loyalty).toBeNull();
    expect(hub.wifi).toEqual({ ssid: "Guest", password: null });
    expect(JSON.stringify(hub)).not.toContain("ownerPin");
  });
});

describe("platform (demo store)", () => {
  it("creates an isolated restaurant with its own tables, menu and settings", async () => {
    const repo = new MemoryRepo();
    const { id } = await repo.createRestaurant({
      name: "Karachi Grill", slug: "karachi-grill", plan: "pro", allowedModules: ["loyalty"], ownerPin: "4321", tableCount: 6,
    });
    await expect(repo.createRestaurant({ name: "X", slug: "karachi-grill", plan: "free", allowedModules: [], tableCount: 1 }))
      .rejects.toThrow(/taken/);
    const view = await repo.getStaffView(id);
    expect(view.tables).toHaveLength(6);
    expect(view.tables.every((t) => t.qrToken.length === 24)).toBe(true);
    expect((await repo.getStaffView()).tables).toHaveLength(tables.length); // default restaurant untouched
    expect(verifyPin("4321", (await repo.getAccount(id))!.ownerPinHash)).toBe(true);

    const cat = await repo.saveCategory(id, { name: "BBQ" });
    const dish = await repo.saveMenuItem(id, {
      categoryId: cat.id, stationId: view.stations[0].id, name: "Tikka", description: "Smoky", price: 650, serves: 1,
      spice: "medium", allergens: ["dairy"], dietaryTags: ["halal"], prepMinutes: 15, isAvailable: true,
    });
    await expect(repo.deleteCategory(id, cat.id)).rejects.toThrow(/dishes first/);
    const t = view.tables[0];
    await repo.placeOrder(t.id, [{ menuItemId: dish.id, quantity: 2 }]);
    // A dish from another restaurant can't be ordered here.
    await expect(repo.placeOrder(t.id, [{ menuItemId: menuItems[0].id, quantity: 1 }])).rejects.toThrow(/not found/);
    await expect(repo.deleteMenuItem(id, dish.id)).rejects.toThrow(/unavailable instead/);

    await repo.updateRestaurant(id, { status: "suspended" });
    expect((await repo.listRestaurants()).find((r) => r.id === id)).toMatchObject({
      status: "suspended", stats: { tables: 6, activeTables: 1, ordersToday: 1 },
    });
  });

  it("refuses to switch the geofence on without a location", async () => {
    const repo = new MemoryRepo();
    await expect(repo.updateSettings(RID, { geofenceEnabled: true, geofenceLat: null })).rejects.toThrow(/location/);
  });
});

describe("Phase 2 migration (Postgres)", () => {
  it("creates settings rows, enforces the stamp cooldown and redeems in the database", async () => {
    const db = await freshDb();
    const one = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0];

    expect((await one<{ n: number }>("select count(*)::int n from restaurant_settings")).n).toBe(1);
    const other = await one<{ id: string }>("insert into restaurants (name, slug) values ('Test', 'test') returning id");
    expect((await one<{ n: number }>("select count(*)::int n from restaurant_settings where restaurant_id = $1", [other.id])).n).toBe(1);

    await expect(db.query("insert into loyalty_members (restaurant_id, phone, name) values ($1, '03001234567', 'A')", [RID]))
      .rejects.toThrow(/check/);
    const m = await one<{ id: string; card_code: string }>(
      "insert into loyalty_members (restaurant_id, phone, name) values ($1, '+923001234567', 'Ayesha') returning id, card_code", [RID]);
    expect(m.card_code).toMatch(/^MZ[0-9A-F]{12}$/);
    await expect(db.query("insert into loyalty_members (restaurant_id, phone, name) values ($1, '+923001234567', 'B')", [RID]))
      .rejects.toThrow(/unique/);

    await db.query("select loyalty_add_visit($1, 'staff_scan')", [m.id]);
    await expect(db.query("select loyalty_add_visit($1, 'phone')", [m.id])).rejects.toThrow(/Already stamped/);
    // Pretend the last stamp was 13 hours ago (cooldown is 12 h).
    await db.query("update loyalty_members set last_stamp_at = now() - interval '13 hours' where id = $1", [m.id]);
    await db.query("select loyalty_add_visit($1, 'phone', $2)", [m.id, uid("e", 1)]);

    const after = await one<{ stamps: number; visits: number }>("select stamps, visits from loyalty_members where id = $1", [m.id]);
    expect(after).toEqual({ stamps: 2, visits: 2 });
    expect((await one<{ n: number }>("select count(*)::int n from loyalty_transactions where member_id = $1", [m.id])).n).toBe(2);

    await expect(db.query("select loyalty_redeem($1)", [m.id])).rejects.toThrow(/not full/);
    await db.query("update restaurant_settings set stamps_required = 2 where restaurant_id = $1", [RID]);
    await db.query("select loyalty_redeem($1)", [m.id]);
    expect((await one<{ stamps: number; rewards_redeemed: number }>(
      "select stamps, rewards_redeemed from loyalty_members where id = $1", [m.id]))).toEqual({ stamps: 0, rewards_redeemed: 1 });

    await expect(db.query("update restaurant_settings set geofence_enabled = true, geofence_lat = null where restaurant_id = $1", [RID]))
      .rejects.toThrow(/check/);
    await expect(db.query("insert into anonymous_feedback (restaurant_id, message) values ($1, 'ok')", [RID])).rejects.toThrow(/check/);
    await expect(db.query("insert into table_scans (restaurant_id, table_id, source) values ($1, $2, 'sms')", [RID, uid("e", 1)]))
      .rejects.toThrow(/check/);

    const rls = await db.query<{ relname: string }>(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect(rls.rows).toEqual([]);
  });
});
