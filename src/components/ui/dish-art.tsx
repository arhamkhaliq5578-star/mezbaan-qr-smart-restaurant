/** Placeholder artwork until real dish photos are uploaded (menu_items.image_url). */
const RULES: [RegExp, string][] = [
  [/platter|feast/i, "🍱"], [/date night|deal/i, "💞"], [/karahi|handi/i, "🍲"], [/biryani|pulao/i, "🍛"],
  [/seekh|kebab|boti|tikka/i, "🍢"], [/fish/i, "🐟"], [/naan|roti/i, "🫓"], [/samosa|chaat/i, "🥟"],
  [/dahi|bhallay/i, "🥣"], [/daal|lentil/i, "🫘"], [/palak|paneer/i, "🥬"], [/margarita|lime|soda/i, "🍹"],
  [/lassi/i, "🥛"], [/chai|tea/i, "🍵"], [/jamun/i, "🍯"], [/kulfi|falooda/i, "🍨"], [/kheer/i, "🍮"],
];
const GRADIENTS = [
  "from-amber-200 to-rose-300 dark:from-amber-900/60 dark:to-rose-900/60",
  "from-orange-200 to-red-300 dark:from-orange-900/60 dark:to-red-900/60",
  "from-yellow-100 to-amber-300 dark:from-yellow-900/50 dark:to-amber-900/60",
  "from-emerald-100 to-teal-200 dark:from-emerald-900/50 dark:to-teal-900/60",
  "from-sky-100 to-indigo-200 dark:from-sky-900/50 dark:to-indigo-900/60",
];

export function dishEmoji(name: string) {
  return RULES.find(([re]) => re.test(name))?.[1] ?? "🍽️";
}

export function DishArt({ name, imageUrl, className = "", size = "text-5xl" }: {
  name: string; imageUrl?: string | null; className?: string; size?: string;
}) {
  if (imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- restaurant-uploaded URLs from any host
    return <img src={imageUrl} alt={name} className={`object-cover ${className}`} loading="lazy" />;
  }
  const g = GRADIENTS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADIENTS.length];
  return (
    <div aria-hidden className={`grid place-items-center bg-gradient-to-br ${g} ${className}`}>
      <span className={`${size} drop-shadow-sm`}>{dishEmoji(name)}</span>
    </div>
  );
}
