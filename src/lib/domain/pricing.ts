import type { CartLine, MenuItem } from "./types";

export interface Totals {
  subtotal: number;
  tax: number;
  serviceCharge: number;
  total: number;
  itemCount: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Same rounding rules as recalc_order_totals() in the database. */
export function computeTotals(
  lines: { unitPrice: number; quantity: number }[],
  taxRate: number,
  serviceRate = 0,
  discount = 0,
): Totals {
  const subtotal = round2(lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0));
  const tax = round2(subtotal * taxRate);
  const serviceCharge = round2(subtotal * serviceRate);
  return {
    subtotal,
    tax,
    serviceCharge,
    total: Math.max(0, round2(subtotal + tax + serviceCharge - discount)),
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
  };
}

export function cartTotals(cart: CartLine[], menu: MenuItem[], taxRate: number, serviceRate = 0): Totals {
  const byId = new Map(menu.map((m) => [m.id, m]));
  const lines = cart.flatMap((c) => {
    const item = byId.get(c.menuItemId);
    return item ? [{ unitPrice: item.price, quantity: c.quantity }] : [];
  });
  return computeTotals(lines, taxRate, serviceRate);
}

export function formatMoney(amount: number, currency = "PKR"): string {
  const formatted = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 }).format(amount);
  return currency === "PKR" ? `Rs ${formatted}` : `${currency} ${formatted}`;
}
