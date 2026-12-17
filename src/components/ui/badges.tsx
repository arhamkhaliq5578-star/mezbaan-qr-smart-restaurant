import type { Allergen, DietaryTag, SpiceLevel } from "@/lib/domain/types";

const SPICE_COUNT: Record<SpiceLevel, number> = { none: 0, mild: 1, medium: 2, hot: 3, extra_hot: 4 };
export const SPICE_LABEL: Record<SpiceLevel, string> = {
  none: "Not spicy", mild: "Mild", medium: "Medium", hot: "Hot", extra_hot: "Extra hot",
};

export function SpiceMeter({ level }: { level: SpiceLevel }) {
  const n = SPICE_COUNT[level];
  if (n === 0) return null;
  return (
    <span className="inline-flex items-center gap-0.5 text-xs" title={SPICE_LABEL[level]} aria-label={`Spice: ${SPICE_LABEL[level]}`}>
      {Array.from({ length: n }, (_, i) => <span key={i} aria-hidden>🌶️</span>)}
    </span>
  );
}

export const ALLERGEN_LABEL: Record<Allergen, string> = {
  gluten: "Gluten", dairy: "Dairy", nuts: "Tree nuts", peanuts: "Peanuts", egg: "Egg", soy: "Soy",
  fish: "Fish", shellfish: "Shellfish", sesame: "Sesame", mustard: "Mustard",
};

export const TAG_LABEL: Record<DietaryTag, { label: string; icon: string }> = {
  vegetarian: { label: "Vegetarian", icon: "🌱" },
  vegan: { label: "Vegan", icon: "🌿" },
  halal: { label: "Halal", icon: "✓" },
  gluten_free: { label: "Gluten-free", icon: "🌾" },
  high_protein: { label: "High protein", icon: "💪" },
  kids: { label: "Kids' favourite", icon: "🧒" },
};

export function AllergenChips({ allergens }: { allergens: Allergen[] }) {
  if (!allergens.length) return <span className="text-xs text-muted">No listed allergens</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {allergens.map((a) => (
        <span key={a} className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
          {ALLERGEN_LABEL[a]}
        </span>
      ))}
    </span>
  );
}
