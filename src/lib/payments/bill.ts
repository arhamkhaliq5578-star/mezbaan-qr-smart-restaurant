import type { Order } from "@/lib/domain/types";
import type { Bill, Payment } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Orders a guest can pay now: approved by staff, not cancelled, not already paid or being paid. */
export function billableOrders(orders: Order[]): Order[] {
  return orders.filter((o) => o.paymentStatus === "unpaid" && o.status !== "awaiting_approval" && o.status !== "cancelled");
}

export function computeBill(sessionId: string | null, orders: Order[], pending: Payment | null): Bill {
  const due = billableOrders(orders);
  return {
    sessionId,
    due: round2(due.reduce((s, o) => s + o.total, 0)),
    dueOrders: due.map((o) => ({ id: o.id, orderNumber: o.orderNumber, total: o.total })),
    paid: round2(orders.filter((o) => o.paymentStatus === "paid").reduce((s, o) => s + o.total, 0)),
    awaitingApproval: orders.filter((o) => o.status === "awaiting_approval").length,
    pending: pending ? { ref: pending.ref, method: pending.method, amount: pending.amount, createdAt: pending.createdAt } : null,
  };
}

/** Short reference accepted by both JazzCash (pp_TxnRefNo, max 20) and Easypaisa (orderRefNum). */
export function newPaymentRef(now = Date.now(), rand: () => number = Math.random): string {
  const t = now.toString(36).toUpperCase();
  let r = "";
  for (let i = 0; i < 6; i++) r += Math.floor(rand() * 36).toString(36).toUpperCase();
  return `MZ${t}${r}`.slice(0, 20);
}
