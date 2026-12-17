"use client";

import { useState } from "react";
import { cartTotals, formatMoney } from "@/lib/domain/pricing";
import { CALL_LABEL } from "@/lib/domain/status";
import type { CartLine, Menu, MenuItem, WaiterCall, WaiterCallType } from "@/lib/domain/types";
import { WAITER_CALL_TYPES } from "@/lib/domain/types";
import { AllergenChips, SPICE_LABEL, SpiceMeter, TAG_LABEL } from "@/components/ui/badges";
import { DishArt } from "@/components/ui/dish-art";
import { Sheet } from "@/components/ui/sheet";
import { Stepper } from "./menu-browser";

const UPSELL_CATEGORY: Record<string, string> = { bread: "Breads", drink: "Drinks", dessert: "Desserts" };

/* ------------------------------------------------------------------ Dish details */

type DishSheetProps = {
  menu: Menu;
  onClose: () => void;
  onAdd: (id: string, qty: number, notes?: string) => void;
};

export function DishSheet({ item, ...rest }: DishSheetProps & { item: MenuItem | null }) {
  // Keyed by dish so quantity and notes start fresh for every dish.
  return item ? <DishDetails key={item.id} item={item} {...rest} /> : null;
}

function DishDetails({ item, menu, onClose, onAdd }: DishSheetProps & { item: MenuItem }) {
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState("");

  const pairings = item.upsellTags.flatMap((tag) => {
    const cat = menu.categories.find((c) => c.name === UPSELL_CATEGORY[tag]);
    return cat ? menu.items.filter((m) => m.categoryId === cat.id && m.isAvailable).slice(0, 2) : [];
  });
  const tooLong = notes.length > 200;

  return (
    <Sheet
      open
      onClose={onClose}
      title={item.name}
      footer={
        <div className="flex items-center gap-3">
          <Stepper value={qty} onChange={(d) => setQty((q) => Math.max(1, Math.min(50, q + d)))} label={item.name} />
          <button
            disabled={!item.isAvailable || tooLong}
            onClick={() => {
              onAdd(item.id, qty, notes);
              onClose();
            }}
            className="flex-1 rounded-2xl bg-brand py-3.5 font-semibold text-brand-ink transition active:scale-[0.99] disabled:opacity-50"
          >
            {item.isAvailable ? `Add ${qty} · ${formatMoney(item.price * qty)}` : "Sold out"}
          </button>
        </div>
      }
    >
      <DishArt name={item.name} imageUrl={item.imageUrl} className="-mx-5 -mt-4 mb-4 h-48 w-[calc(100%+2.5rem)]" size="text-7xl" />
      {item.nameUr && <p className="font-urdu text-right text-lg text-muted" lang="ur" dir="rtl">{item.nameUr}</p>}
      <p className="text-[15px] leading-relaxed">{item.description}</p>

      {item.comboComponents && (
        <div className="mt-3 rounded-2xl bg-surface-2 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">In this deal</p>
          <ul className="mt-1 text-sm">
            {item.comboComponents.map((c) => <li key={c.name}>{c.quantity} × {c.name}</li>)}
          </ul>
        </div>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-2xl border border-line p-3">
          <dt className="text-xs text-muted">Portion</dt>
          <dd className="font-medium">{item.portion ?? "Regular"}{item.serves > 1 ? ` · serves ${item.serves}` : ""}</dd>
        </div>
        <div className="rounded-2xl border border-line p-3">
          <dt className="text-xs text-muted">Spice</dt>
          <dd className="flex items-center gap-1 font-medium">{SPICE_LABEL[item.spice]} <SpiceMeter level={item.spice} /></dd>
        </div>
        <div className="rounded-2xl border border-line p-3">
          <dt className="text-xs text-muted">Ready in about</dt>
          <dd className="font-medium">{item.prepMinutes} min</dd>
        </div>
        <div className="rounded-2xl border border-line p-3">
          <dt className="text-xs text-muted">Diet</dt>
          <dd className="font-medium">{item.dietaryTags.map((t) => TAG_LABEL[t].label).join(", ") || "–"}</dd>
        </div>
      </dl>

      <div className="mt-4">
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Allergens</p>
        <AllergenChips allergens={item.allergens} />
      </div>

      <label className="mt-4 block">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Special requests</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          placeholder="e.g. less oil, no green chillies"
          aria-invalid={tooLong}
          className="mt-1 w-full rounded-2xl border border-line bg-surface px-3 py-2 text-[15px] outline-none focus:ring-2 focus:ring-brand/40 aria-[invalid=true]:border-red-500"
        />
        <span className={`text-xs ${tooLong ? "text-red-600" : "text-muted"}`}>{notes.length}/200</span>
      </label>

      {pairings.length > 0 && (
        <div className="mt-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Goes well with</p>
          <div className="flex gap-2">
            {pairings.map((p) => (
              <button
                key={p.id}
                onClick={() => onAdd(p.id, 1)}
                className="flex flex-1 items-center gap-2 rounded-2xl border border-line p-2 text-left text-sm transition hover:bg-surface-2"
              >
                <DishArt name={p.name} className="size-10 shrink-0 rounded-xl" size="text-xl" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="text-xs text-muted">+ {formatMoney(p.price)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ Cart */

export function CartSheet({ open, onClose, lines, menu, onQuantity, onPlace, placing, error, blocked = false }: {
  open: boolean;
  onClose: () => void;
  lines: CartLine[];
  menu: Menu;
  onQuantity: (index: number, qty: number) => void;
  onPlace: (notes: string) => void;
  placing: boolean;
  error: string | null;
  /** Outside the geofence: cart stays visible, ordering is off. */
  blocked?: boolean;
}) {
  const [notes, setNotes] = useState("");
  const byId = new Map(menu.items.map((m) => [m.id, m]));
  const totals = cartTotals(lines, menu.items, menu.restaurant.taxRate, menu.restaurant.serviceRate);
  const unavailable = lines.filter((l) => !byId.get(l.menuItemId)?.isAvailable);
  const tooLong = notes.length > 500;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Your order"
      footer={
        lines.length > 0 && (
          <div className="space-y-3">
            {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{error}</p>}
            <button
              disabled={placing || unavailable.length > 0 || tooLong || blocked}
              onClick={() => onPlace(notes)}
              className="w-full rounded-2xl bg-brand py-4 text-base font-semibold text-brand-ink transition active:scale-[0.99] disabled:opacity-50"
            >
              {placing ? "Sending…" : `Place order · ${formatMoney(totals.total)}`}
            </button>
            <p className="text-center text-xs text-muted">A waiter confirms your order, then it goes straight to the kitchen.</p>
          </div>
        )
      }
    >
      {lines.length === 0 ? (
        <div className="py-10 text-center text-muted">
          <p className="text-4xl">🛒</p>
          <p className="mt-2">Your cart is empty.</p>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {lines.map((l, i) => {
              const m = byId.get(l.menuItemId);
              if (!m) return null;
              return (
                <li key={`${l.menuItemId}-${l.notes ?? ""}`} className="flex items-center gap-3 py-3">
                  <DishArt name={m.name} imageUrl={m.imageUrl} className="size-12 shrink-0 rounded-xl" size="text-2xl" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{m.name}</p>
                    {l.notes && <p className="truncate text-xs text-muted">“{l.notes}”</p>}
                    {!m.isAvailable && <p className="text-xs font-semibold text-red-600">Sold out, please remove</p>}
                    <p className="text-sm text-muted">{formatMoney(m.price * l.quantity)}</p>
                  </div>
                  <Stepper value={l.quantity} onChange={(d) => onQuantity(i, l.quantity + d)} label={m.name} />
                </li>
              );
            })}
          </ul>
          <label className="mt-2 block">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">Note for the kitchen</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Allergies, birthday surprise, serve starters first…"
              aria-invalid={tooLong}
              className="mt-1 w-full rounded-2xl border border-line bg-surface px-3 py-2 text-[15px] outline-none focus:ring-2 focus:ring-brand/40 aria-[invalid=true]:border-red-500"
            />
            {tooLong && <span className="text-xs text-red-600">Keep it under 500 characters</span>}
          </label>
          <dl className="mt-4 space-y-1 text-sm">
            <Row label="Subtotal" value={formatMoney(totals.subtotal)} />
            <Row label={`GST (${Math.round(menu.restaurant.taxRate * 100)}%)`} value={formatMoney(totals.tax)} />
            {totals.serviceCharge > 0 && <Row label="Service" value={formatMoney(totals.serviceCharge)} />}
            <Row label="Total" value={formatMoney(totals.total)} strong />
          </dl>
        </>
      )}
    </Sheet>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "border-t border-line pt-2 text-base font-semibold" : "text-muted"}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ Call waiter */

export function WaiterSheet({ open, onClose, calls, onCall, sending, error, blocked = false }: {
  open: boolean;
  onClose: () => void;
  calls: WaiterCall[];
  onCall: (type: WaiterCallType, note?: string) => void;
  sending: WaiterCallType | null;
  error: string | null;
  blocked?: boolean;
}) {
  const [note, setNote] = useState("");
  const openByType = new Map(calls.map((c) => [c.type, c]));
  return (
    <Sheet open={open} onClose={onClose} title="Call a waiter">
      <div className="grid grid-cols-2 gap-3">
        {WAITER_CALL_TYPES.map((t) => {
          const call = openByType.get(t);
          return (
            <button
              key={t}
              disabled={!!call || sending !== null || blocked}
              onClick={() => onCall(t, note)}
              className={`flex flex-col items-center gap-1 rounded-2xl border p-4 text-center transition active:scale-[0.98] ${
                call ? "border-emerald-400 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950" : "border-line bg-surface hover:bg-surface-2"
              } ${t === "help" ? "col-span-2" : ""}`}
            >
              <span className="text-3xl" aria-hidden>{CALL_LABEL[t].emoji}</span>
              <span className="font-semibold">{CALL_LABEL[t].label}</span>
              <span className="text-xs text-muted">
                {sending === t ? "Sending…" : call ? (call.status === "acknowledged" ? "✓ On the way" : "Sent · waiting for staff") : "Tap to request"}
              </span>
            </button>
          );
        })}
      </div>
      <label className="mt-4 block">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Anything else? (optional)</span>
        <input
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. a high chair please"
          className="mt-1 w-full rounded-2xl border border-line bg-surface px-3 py-2.5 text-[15px] outline-none focus:ring-2 focus:ring-brand/40"
        />
      </label>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </Sheet>
  );
}
