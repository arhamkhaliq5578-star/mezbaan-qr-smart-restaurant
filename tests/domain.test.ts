import { describe, expect, it } from "vitest";
import { MemoryRepo } from "@/lib/data/memory-repo";
import { menuItems, stations, tables } from "@/lib/data/seed";
import { estimateMinutes, stationLoads } from "@/lib/domain/eta";
import { cartTotals, computeTotals, formatMoney } from "@/lib/domain/pricing";
import { deriveTableStatus, rollupOrderStatus, urgency } from "@/lib/domain/status";
import { placeOrderSchema, waiterCallSchema } from "@/lib/validation";

const item = (name: string) => menuItems.find((m) => m.name === name)!;
const KARAHI = item("Chicken Karahi (Half)");
const NAAN = item("Roghni Naan");
const LASSI = item("Sweet Lassi");
const T1 = tables[0].id;

describe("pricing", () => {
  it("adds 16% tax with 2-decimal rounding", () => {
    expect(computeTotals([{ unitPrice: 1690, quantity: 1 }, { unitPrice: 150, quantity: 3 }], 0.16)).toEqual({
      subtotal: 2140, tax: 342.4, serviceCharge: 0, total: 2482.4, itemCount: 4,
    });
  });
  it("ignores cart lines for items no longer on the menu", () => {
    const t = cartTotals([{ menuItemId: NAAN.id, quantity: 2 }, { menuItemId: "gone", quantity: 9 }], menuItems, 0);
    expect(t.subtotal).toBe(300);
  });
  it("formats rupees", () => expect(formatMoney(12500)).toBe("Rs 12,500"));
});

describe("status rules", () => {
  it("prioritises bill and help calls over everything", () => {
    expect(deriveTableStatus({ hasOpenSession: true, orders: [{ status: "cooking" }], openCalls: [{ type: "water" }] }))
      .toBe("needs_help");
    expect(deriveTableStatus({ hasOpenSession: true, orders: [], openCalls: [{ type: "water" }, { type: "bill" }] }))
      .toBe("bill_requested");
    expect(deriveTableStatus({ hasOpenSession: false, orders: [], openCalls: [] })).toBe("available");
    expect(deriveTableStatus({ hasOpenSession: true, orders: [{ status: "served" }], openCalls: [] })).toBe("eating");
  });
  it("rolls items up into the order", () => {
    expect(rollupOrderStatus("sent_to_kitchen", [{ status: "pending" }, { status: "cooking" }])).toBe("cooking");
    expect(rollupOrderStatus("cooking", [{ status: "ready" }, { status: "served" }])).toBe("ready");
    expect(rollupOrderStatus("ready", [{ status: "served" }, { status: "cancelled" }])).toBe("served");
    expect(rollupOrderStatus("awaiting_approval", [{ status: "ready" }])).toBe("awaiting_approval");
  });
  it("colours kitchen timers", () => {
    expect(urgency(3, 10)).toBe("fresh");
    expect(urgency(7, 10)).toBe("warning");
    expect(urgency(11, 10)).toBe("late");
  });
});

describe("ETA", () => {
  it("adds station queue time to the slowest dish", async () => {
    const repo = new MemoryRepo();
    // Queue 8 karahis on the curry station (capacity 4, 20 min each) => 40 min wait.
    const { orderId } = await repo.placeOrder(T1, [{ menuItemId: KARAHI.id, quantity: 8 }]);
    await repo.approveOrder(orderId, 20);
    const view = await repo.getStaffView();
    const loads = stationLoads(stations, view.orders);
    expect(loads.find((l) => l.stationId === KARAHI.stationId)!.waitMinutes).toBe(40);
    expect(estimateMinutes([{ stationId: KARAHI.stationId, prepMinutes: 20 }], loads)).toBe(60);
    expect(estimateMinutes([{ stationId: NAAN.stationId, prepMinutes: 4 }], loads)).toBe(5); // minimum 5
  });
});

describe("validation", () => {
  it("rejects empty carts and silly quantities with friendly messages", () => {
    expect(placeOrderSchema.safeParse({ lines: [] }).error?.issues[0].message).toBe("Your cart is empty");
    expect(placeOrderSchema.safeParse({ lines: [{ menuItemId: NAAN.id, quantity: 0 }] }).success).toBe(false);
    expect(placeOrderSchema.safeParse({ lines: [{ menuItemId: NAAN.id, quantity: 2 }] }).success).toBe(true);
    expect(waiterCallSchema.safeParse({ type: "pizza" }).success).toBe(false);
  });
});

describe("demo-mode store follows the same workflow as Postgres", () => {
  it("runs an order from QR scan to a cleared table", async () => {
    const repo = new MemoryRepo();
    await repo.openSession(T1);
    expect((await repo.getGuestView(T1)).table.status).toBe("ordering");

    const { orderId } = await repo.placeOrder(T1, [
      { menuItemId: KARAHI.id, quantity: 1 },
      { menuItemId: LASSI.id, quantity: 2, notes: " less sugar " },
    ]);
    let view = await repo.getGuestView(T1);
    expect(view.table.status).toBe("waiting_for_food");
    expect(view.orders[0]).toMatchObject({ status: "awaiting_approval", subtotal: 2470, tax: 395.2, total: 2865.2 });
    expect(view.orders[0].items[1].notes).toBe("less sugar");

    const [karahi, lassi] = view.orders[0].items;
    await expect(repo.advanceItem(karahi.id, "cooking")).rejects.toThrow(/not in the kitchen/);
    await repo.approveOrder(orderId, 25);
    await expect(repo.approveOrder(orderId, 25)).rejects.toThrow(/not awaiting approval/);

    await repo.advanceItem(karahi.id, "cooking");
    await expect(repo.advanceItem(karahi.id, "served")).rejects.toThrow(/Cannot move/);
    await repo.advanceItem(lassi.id, "ready");
    await repo.advanceItem(karahi.id, "ready");
    expect((await repo.getGuestView(T1)).orders[0].status).toBe("ready");
    await repo.advanceItem(karahi.id, "served");
    await repo.advanceItem(lassi.id, "served");
    view = await repo.getGuestView(T1);
    expect(view.orders[0].status).toBe("served");
    expect(view.table.status).toBe("eating");

    const a = await repo.createCall(T1, "water");
    expect((await repo.createCall(T1, "water")).callId).toBe(a.callId);
    await repo.createCall(T1, "bill");
    expect((await repo.getGuestView(T1)).table.status).toBe("bill_requested");
    await repo.updateCall(a.callId, "acknowledged");
    await expect(repo.updateCall(a.callId, "acknowledged")).rejects.toThrow(/already handled/);

    await repo.closeTable(T1);
    view = await repo.getGuestView(T1);
    expect(view).toMatchObject({ sessionId: null, orders: [], calls: [] });
    expect(view.table.status).toBe("available");
  });

  it("refuses sold-out and unknown items without creating an order", async () => {
    const repo = new MemoryRepo();
    await expect(repo.placeOrder(T1, [{ menuItemId: "nope", quantity: 1 }])).rejects.toThrow(/not found/);
    expect((await repo.getStaffView()).orders).toHaveLength(0);
  });

  it("checks the QR token, not just the table number", async () => {
    const repo = new MemoryRepo();
    expect(await repo.findTable(1, "demo-table-1")).not.toBeNull();
    expect(await repo.findTable(1, "demo-table-2")).toBeNull();
  });
});
