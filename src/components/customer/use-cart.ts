"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { CartLine } from "@/lib/domain/types";

/* Cart per table, kept in localStorage so a refresh or a locked phone doesn't lose it. */

const EMPTY: CartLine[] = [];
const cache = new Map<string, CartLine[]>();
const listeners = new Set<() => void>();

function read(key: string): CartLine[] {
  if (!cache.has(key)) {
    let lines = EMPTY;
    try {
      const raw = localStorage.getItem(key);
      if (raw) lines = JSON.parse(raw);
    } catch {}
    cache.set(key, lines);
  }
  return cache.get(key)!;
}

function write(key: string, update: (prev: CartLine[]) => CartLine[]) {
  const next = update(read(key));
  cache.set(key, next);
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function useCart(tableNumber: number) {
  const key = `mezbaan-cart-${tableNumber}`;
  const lines = useSyncExternalStore(subscribe, () => read(key), () => EMPTY);
  const set = useCallback((u: (prev: CartLine[]) => CartLine[]) => write(key, u), [key]);

  /** Lines with the same dish and same notes merge. */
  const add = useCallback((menuItemId: string, quantity = 1, notes?: string) => {
    const n = notes?.trim() || undefined;
    set((prev) => {
      const i = prev.findIndex((l) => l.menuItemId === menuItemId && (l.notes ?? "") === (n ?? ""));
      if (i === -1) return [...prev, { menuItemId, quantity: Math.min(50, quantity), notes: n }];
      return prev.map((l, j) => (j === i ? { ...l, quantity: Math.min(50, l.quantity + quantity) } : l));
    });
  }, [set]);

  const setQuantity = useCallback((index: number, quantity: number) => {
    set((prev) =>
      quantity <= 0 ? prev.filter((_, i) => i !== index) : prev.map((l, i) => (i === index ? { ...l, quantity: Math.min(50, quantity) } : l)),
    );
  }, [set]);

  /** Quick +/- from the menu list: acts on the line without notes. */
  const bump = useCallback((menuItemId: string, delta: number) => {
    set((prev) => {
      const i = prev.findIndex((l) => l.menuItemId === menuItemId && !l.notes);
      if (i === -1) return delta > 0 ? [...prev, { menuItemId, quantity: delta }] : prev;
      const q = prev[i].quantity + delta;
      return q <= 0 ? prev.filter((_, j) => j !== i) : prev.map((l, j) => (j === i ? { ...l, quantity: Math.min(50, q) } : l));
    });
  }, [set]);

  const clear = useCallback(() => set(() => EMPTY), [set]);
  const countOf = (menuItemId: string) => lines.filter((l) => l.menuItemId === menuItemId).reduce((n, l) => n + l.quantity, 0);

  return { lines, add, setQuantity, bump, clear, countOf };
}
