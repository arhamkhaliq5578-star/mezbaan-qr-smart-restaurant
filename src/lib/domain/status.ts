import type { ItemStatus, Order, OrderStatus, TableStatus, WaiterCall, WaiterCallType } from "./types";

/**
 * Live table status. Mirrors refresh_table_status() in 0002_order_functions.sql.
 * Priority: bill requested > needs help > available > waiting for food > eating > ordering.
 */
export function deriveTableStatus(input: {
  hasOpenSession: boolean;
  orders: Pick<Order, "status">[];
  openCalls: Pick<WaiterCall, "type">[];
}): TableStatus {
  if (input.openCalls.some((c) => c.type === "bill")) return "bill_requested";
  if (input.openCalls.length > 0) return "needs_help";
  if (!input.hasOpenSession) return "available";
  const live: OrderStatus[] = ["awaiting_approval", "sent_to_kitchen", "cooking", "ready"];
  if (input.orders.some((o) => live.includes(o.status))) return "waiting_for_food";
  if (input.orders.some((o) => o.status === "served" || o.status === "paid")) return "eating";
  return "ordering";
}

/** Mirrors trg_order_items_rollup(): item statuses roll up into the order status. */
export function rollupOrderStatus(current: OrderStatus, items: { status: ItemStatus }[]): OrderStatus {
  if (current === "awaiting_approval" || current === "paid" || current === "cancelled") return current;
  const live = items.filter((i) => i.status !== "cancelled");
  if (live.length === 0) return current;
  const served = live.filter((i) => i.status === "served").length;
  const ready = live.filter((i) => i.status === "ready").length;
  const started = live.some((i) => i.status !== "pending");
  if (served === live.length) return "served";
  if (ready + served === live.length) return "ready";
  if (started) return "cooking";
  return current;
}

/** Allowed one-tap moves. Mirrors advance_item(). */
export function canAdvance(from: ItemStatus, to: ItemStatus): boolean {
  return (
    (from === "pending" && to === "cooking") ||
    (from === "cooking" && to === "ready") ||
    (from === "ready" && to === "served") ||
    (from === "pending" && to === "ready")
  );
}

export function nextItemStatus(from: ItemStatus): ItemStatus | null {
  switch (from) {
    case "pending":
      return "cooking";
    case "cooking":
      return "ready";
    case "ready":
      return "served";
    default:
      return null;
  }
}

export type Urgency = "fresh" | "warning" | "late";

/** Colour-coded kitchen timer: green under 60% of prep time, amber until 100%, red after. */
export function urgency(elapsedMinutes: number, expectedMinutes: number): Urgency {
  if (elapsedMinutes >= expectedMinutes) return "late";
  if (elapsedMinutes >= expectedMinutes * 0.6) return "warning";
  return "fresh";
}

export const TABLE_STATUS_LABEL: Record<TableStatus, string> = {
  available: "Available",
  ordering: "Ordering",
  waiting_for_food: "Waiting for food",
  eating: "Eating",
  needs_help: "Needs help",
  bill_requested: "Bill requested",
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_approval: "Waiting for staff to confirm",
  sent_to_kitchen: "Sent to kitchen",
  cooking: "Cooking",
  ready: "Ready, on its way",
  served: "Served",
  paid: "Paid",
  cancelled: "Cancelled",
};

export const CALL_LABEL: Record<WaiterCallType, { label: string; emoji: string }> = {
  water: { label: "Water", emoji: "💧" },
  cutlery: { label: "Cutlery", emoji: "🍴" },
  napkins: { label: "Napkins", emoji: "🧻" },
  bill: { label: "Bill", emoji: "🧾" },
  help: { label: "General help", emoji: "🙋" },
};
