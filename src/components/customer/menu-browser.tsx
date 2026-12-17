"use client";

import { useMemo, useState } from "react";
import { formatMoney } from "@/lib/domain/pricing";
import type { Menu, MenuItem, SpiceLevel } from "@/lib/domain/types";
import { SpiceMeter, TAG_LABEL } from "@/components/ui/badges";
import { DishArt } from "@/components/ui/dish-art";

type FilterId = "veg" | "gf" | "no_nuts" | "no_dairy" | "mild" | "budget";
const FILTERS: { id: FilterId; label: string; test: (m: MenuItem) => boolean }[] = [
  { id: "veg", label: "🌱 Vegetarian", test: (m) => m.dietaryTags.includes("vegetarian") },
  { id: "gf", label: "🌾 Gluten-free", test: (m) => !m.allergens.includes("gluten") },
  { id: "no_nuts", label: "🥜 No nuts", test: (m) => !m.allergens.includes("nuts") && !m.allergens.includes("peanuts") },
  { id: "no_dairy", label: "🥛 No dairy", test: (m) => !m.allergens.includes("dairy") },
  { id: "mild", label: "😌 Mild only", test: (m) => (["none", "mild"] as SpiceLevel[]).includes(m.spice) },
  { id: "budget", label: "💸 Under Rs 1,000", test: (m) => m.price < 1000 },
];

export function MenuBrowser({
  menu, countOf, onOpen, onBump,
}: {
  menu: Menu;
  countOf: (id: string) => number;
  onOpen: (item: MenuItem) => void;
  onBump: (id: string, delta: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Set<FilterId>>(new Set());
  const [activeCat, setActiveCat] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return menu.items.filter(
      (m) =>
        (!q || m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || (m.nameUr ?? "").includes(q)) &&
        FILTERS.every((f) => !filters.has(f.id) || f.test(m)),
    );
  }, [menu.items, query, filters]);

  const sections = menu.categories
    .map((c) => ({ ...c, items: visible.filter((m) => m.categoryId === c.id) }))
    .filter((c) => c.items.length > 0);

  const toggle = (id: FilterId) =>
    setFilters((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const jump = (id: string) => {
    setActiveCat(id);
    document.getElementById(`cat-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div>
      <div className="sticky top-[60px] z-20 -mx-4 space-y-2 border-b border-line bg-bg/95 px-4 pb-3 pt-2 backdrop-blur">
        <label className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2.5 focus-within:ring-2 focus-within:ring-brand/40">
          <span aria-hidden className="text-muted">🔍</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search karahi, naan, lassi…"
            aria-label="Search the menu"
            className="w-full bg-transparent text-[15px] outline-none placeholder:text-muted"
          />
          {query && (
            <button onClick={() => setQuery("")} aria-label="Clear search" className="text-muted">✕</button>
          )}
        </label>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => toggle(f.id)}
              aria-pressed={filters.has(f.id)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-[13px] transition ${
                filters.has(f.id) ? "border-brand bg-brand text-brand-ink" : "border-line bg-surface text-ink"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <nav className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 text-sm" aria-label="Menu categories">
          {sections.map((c) => (
            <button
              key={c.id}
              onClick={() => jump(c.id)}
              className={`shrink-0 border-b-2 pb-1 font-medium transition ${
                activeCat === c.id ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {c.name}
            </button>
          ))}
        </nav>
      </div>

      {sections.length === 0 && (
        <div className="py-16 text-center text-muted">
          <p className="text-4xl">🍽️</p>
          <p className="mt-2">Nothing matches. Try removing a filter.</p>
        </div>
      )}

      {sections.map((c) => (
        <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-[210px] pt-5">
          <h2 className="flex items-baseline justify-between text-xl font-bold tracking-tight">
            {c.name}
            {c.nameUr && <span className="font-urdu text-base font-normal text-muted" lang="ur" dir="rtl">{c.nameUr}</span>}
          </h2>
          <ul className="mt-2 divide-y divide-line">
            {c.items.map((m) => (
              <DishRow key={m.id} item={m} count={countOf(m.id)} onOpen={() => onOpen(m)} onBump={(d) => onBump(m.id, d)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function DishRow({ item, count, onOpen, onBump }: {
  item: MenuItem; count: number; onOpen: () => void; onBump: (delta: number) => void;
}) {
  const soldOut = !item.isAvailable;
  return (
    <li className={`flex gap-3 py-4 ${soldOut ? "opacity-50" : ""}`}>
      <button onClick={onOpen} className="flex min-w-0 flex-1 gap-3 text-left" aria-label={`${item.name}, details`}>
        <DishArt name={item.name} imageUrl={item.imageUrl} className="size-24 shrink-0 rounded-2xl" size="text-4xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.isCombo && <span className="rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Deal</span>}
            <h3 className="font-semibold leading-tight">{item.name}</h3>
            <SpiceMeter level={item.spice} />
          </div>
          <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-muted">{item.description}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            {item.portion && <span>{item.portion}</span>}
            {item.dietaryTags.filter((t) => t === "vegetarian" || t === "vegan").map((t) => (
              <span key={t} className="text-emerald-700 dark:text-emerald-400">{TAG_LABEL[t].icon} {TAG_LABEL[t].label}</span>
            ))}
            {item.allergens.length > 0 && <span>Contains: {item.allergens.join(", ")}</span>}
          </div>
          <p className="mt-1.5 font-semibold">{formatMoney(item.price)}</p>
        </div>
      </button>
      <div className="flex shrink-0 flex-col justify-end">
        {soldOut ? (
          <span className="text-xs font-semibold text-muted">Sold out</span>
        ) : count === 0 ? (
          <button
            onClick={() => onBump(1)}
            aria-label={`Add ${item.name}`}
            className="grid size-10 place-items-center rounded-full bg-brand text-xl font-semibold text-brand-ink shadow-sm transition active:scale-95"
          >
            +
          </button>
        ) : (
          <Stepper value={count} onChange={(d) => onBump(d)} label={item.name} />
        )}
      </div>
    </li>
  );
}

export function Stepper({ value, onChange, label }: { value: number; onChange: (delta: number) => void; label: string }) {
  return (
    <div className="flex items-center rounded-full border border-line bg-surface">
      <button onClick={() => onChange(-1)} aria-label={`One less ${label}`} className="grid size-9 place-items-center text-lg">−</button>
      <span className="w-6 text-center text-sm font-semibold tabular-nums" aria-live="polite">{value}</span>
      <button onClick={() => onChange(1)} disabled={value >= 50} aria-label={`One more ${label}`} className="grid size-9 place-items-center text-lg disabled:opacity-40">+</button>
    </div>
  );
}
