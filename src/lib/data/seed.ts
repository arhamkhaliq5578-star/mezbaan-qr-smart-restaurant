// Demo restaurant used by demo mode and by supabase/seed.sql (generated with `npm run seed:sql`).
// Replace with the real Mezbaan menu once it's available.
import type {
  Allergen, DietaryTag, DiningTable, KitchenStation, MenuCategory, MenuItem, Restaurant, SpiceLevel,
} from "@/lib/domain/types";
import type { Module, RestaurantSettings } from "@/lib/domain/settings";

/** Deterministic UUIDs so demo links and tests stay stable. */
export const uid = (kind: string, n: number) =>
  `${kind.repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const restaurant: Restaurant = {
  id: uid("a", 1),
  name: "Mezbaan",
  slug: "mezbaan",
  currency: "PKR",
  taxRate: 0.16,
  serviceRate: 0,
  wifiSsid: "Mezbaan-Guests",
  wifiPassword: "mehmannawazi",
};

export const stations: KitchenStation[] = [
  { id: uid("b", 1), code: "tandoor", name: "Tandoor", parallelCapacity: 6, color: "#ea580c" },
  { id: uid("b", 2), code: "curry", name: "Curry & Karahi", parallelCapacity: 4, color: "#dc2626" },
  { id: uid("b", 3), code: "grill", name: "BBQ Grill", parallelCapacity: 5, color: "#b45309" },
  { id: uid("b", 4), code: "drinks", name: "Drinks & Desserts", parallelCapacity: 4, color: "#0891b2" },
];
const S = Object.fromEntries(stations.map((s) => [s.code, s.id])) as Record<string, string>;

export const categories: MenuCategory[] = [
  { id: uid("c", 1), name: "Deals", nameUr: "ڈیلز", sortOrder: 0 },
  { id: uid("c", 2), name: "Starters", nameUr: "اسٹارٹرز", sortOrder: 1 },
  { id: uid("c", 3), name: "BBQ", nameUr: "باربی کیو", sortOrder: 2 },
  { id: uid("c", 4), name: "Karahi & Handi", nameUr: "کڑاہی اور ہانڈی", sortOrder: 3 },
  { id: uid("c", 5), name: "Rice", nameUr: "چاول", sortOrder: 4 },
  { id: uid("c", 6), name: "Breads", nameUr: "روٹی", sortOrder: 5 },
  { id: uid("c", 7), name: "Drinks", nameUr: "مشروبات", sortOrder: 6 },
  { id: uid("c", 8), name: "Desserts", nameUr: "میٹھا", sortOrder: 7 },
];
const C = Object.fromEntries(categories.map((c) => [c.name, c.id])) as Record<string, string>;

type Seed = [
  name: string, nameUr: string, category: string, station: string, price: number,
  description: string, portion: string, serves: number, spice: SpiceLevel,
  allergens: Allergen[], tags: DietaryTag[], prep: number, upsell: string[],
];

const rows: Seed[] = [
  ["Family Feast Platter", "فیملی فیسٹ پلیٹر", "Deals", "grill", 5490,
    "Half chicken karahi, 8 seekh kebabs, 4 chicken tikka pieces, chicken biryani, 6 naans and a 1.5 L drink.",
    "Serves 4-5", 5, "medium", ["dairy", "gluten"], ["halal", "high_protein"], 30, []],
  ["Karahi Date Night", "کڑاہی ڈیٹ نائٹ", "Deals", "curry", 2690,
    "Half chicken karahi, 2 roghni naans, raita, salad and 2 mint margaritas.",
    "Serves 2", 2, "medium", ["dairy", "gluten"], ["halal"], 22, []],
  ["Chicken Malai Boti", "چکن ملائی بوٹی", "Starters", "grill", 1190,
    "Boneless chicken marinated in cream, cheese and white pepper, charred over coal.",
    "10 pieces", 2, "mild", ["dairy"], ["halal", "high_protein", "gluten_free"], 14, ["bread", "drink"]],
  ["Samosa Chaat", "سموسہ چاٹ", "Starters", "drinks", 590,
    "Crushed samosas with chickpeas, yoghurt, tamarind and mint chutney.",
    "1 bowl", 1, "mild", ["gluten", "dairy"], ["vegetarian", "halal"], 6, ["drink"]],
  ["Dahi Bhallay", "دہی بھلے", "Starters", "drinks", 490,
    "Soft lentil dumplings in chilled spiced yoghurt with sweet chutney.",
    "1 bowl", 1, "none", ["dairy"], ["vegetarian", "halal", "gluten_free"], 5, []],
  ["Seekh Kebab", "سیخ کباب", "BBQ", "grill", 1090,
    "Hand-minced beef with green chilli, coriander and house spices, grilled on skewers.",
    "4 skewers", 2, "hot", [], ["halal", "high_protein", "gluten_free"], 15, ["bread", "drink"]],
  ["Chicken Tikka (Leg)", "چکن تکہ", "BBQ", "grill", 690,
    "Classic red-marinated leg piece, smoky and juicy.",
    "1 leg quarter", 1, "medium", ["dairy"], ["halal", "high_protein", "gluten_free"], 18, ["bread", "drink"]],
  ["Beef Behari Boti", "بیف بہاری بوٹی", "BBQ", "grill", 1390,
    "Thin-cut beef tenderised in papaya and mustard oil, flame-kissed.",
    "12 pieces", 2, "hot", ["mustard"], ["halal", "high_protein", "gluten_free"], 16, ["bread"]],
  ["Fish Tikka", "فش تکہ", "BBQ", "grill", 1490,
    "Lahori-spiced boneless fish, grilled with lemon and ajwain.",
    "8 pieces", 2, "medium", ["fish"], ["halal", "high_protein", "gluten_free"], 12, ["drink"]],
  ["Chicken Karahi (Half)", "چکن کڑاہی (آدھی)", "Karahi & Handi", "curry", 1690,
    "Tomato, ginger and green chilli karahi finished in desi ghee.",
    "Half kg", 2, "hot", ["dairy"], ["halal", "gluten_free"], 20, ["bread", "drink"]],
  ["Mutton Karahi (Half)", "مٹن کڑاہی (آدھی)", "Karahi & Handi", "curry", 2890,
    "Tender mutton cooked Peshawari-style with black pepper and tomatoes.",
    "Half kg", 2, "medium", ["dairy"], ["halal", "gluten_free"], 28, ["bread", "drink"]],
  ["Chicken White Handi", "چکن وائٹ ہانڈی", "Karahi & Handi", "curry", 1790,
    "Creamy boneless handi with cashew paste and white pepper.",
    "Serves 2", 2, "mild", ["dairy", "nuts"], ["halal"], 18, ["bread"]],
  ["Daal Makhni", "دال مکھنی", "Karahi & Handi", "curry", 890,
    "Black lentils slow-cooked overnight with butter and cream.",
    "Serves 2", 2, "mild", ["dairy"], ["vegetarian", "halal", "gluten_free"], 8, ["bread"]],
  ["Palak Paneer", "پالک پنیر", "Karahi & Handi", "curry", 990,
    "Fresh spinach with cottage cheese cubes and garlic tadka.",
    "Serves 2", 2, "mild", ["dairy"], ["vegetarian", "halal", "gluten_free"], 12, ["bread"]],
  ["Chicken Biryani", "چکن بریانی", "Rice", "curry", 890,
    "Karachi-style biryani with aloo, plum and saffron, served with raita.",
    "1 plate", 1, "hot", ["dairy"], ["halal", "gluten_free"], 10, ["drink"]],
  ["Vegetable Pulao", "سبزی پلاؤ", "Rice", "curry", 690,
    "Fragrant basmati with seasonal vegetables and whole spices.",
    "1 plate", 1, "none", [], ["vegetarian", "vegan", "halal", "gluten_free"], 10, ["drink"]],
  ["Roghni Naan", "روغنی نان", "Breads", "tandoor", 150,
    "Soft tandoori naan brushed with butter and sesame.",
    "1 naan", 1, "none", ["gluten", "dairy", "sesame"], ["vegetarian", "halal"], 4, []],
  ["Garlic Naan", "گارلک نان", "Breads", "tandoor", 220,
    "Butter naan topped with roasted garlic and coriander.",
    "1 naan", 1, "none", ["gluten", "dairy"], ["vegetarian", "halal"], 5, []],
  ["Cheese Naan", "چیز نان", "Breads", "tandoor", 390,
    "Stuffed with molten mozzarella and cheddar.",
    "1 naan", 1, "none", ["gluten", "dairy"], ["vegetarian", "halal", "kids"], 6, []],
  ["Tandoori Roti", "تندوری روٹی", "Breads", "tandoor", 50,
    "Whole-wheat roti straight from the tandoor.",
    "1 roti", 1, "none", ["gluten"], ["vegan", "vegetarian", "halal"], 3, []],
  ["Mint Margarita", "منٹ مارگریٹا", "Drinks", "drinks", 450,
    "Frozen mint, lemon and soda. Alcohol-free.",
    "400 ml", 1, "none", [], ["vegan", "vegetarian", "halal", "gluten_free"], 3, []],
  ["Sweet Lassi", "میٹھی لسی", "Drinks", "drinks", 390,
    "Thick churned yoghurt with a touch of cardamom.",
    "400 ml", 1, "none", ["dairy"], ["vegetarian", "halal", "gluten_free"], 3, []],
  ["Kashmiri Chai", "کشمیری چائے", "Drinks", "drinks", 350,
    "Pink tea with pistachio and almond.",
    "1 cup", 1, "none", ["dairy", "nuts"], ["vegetarian", "halal", "gluten_free"], 5, []],
  ["Fresh Lime Soda", "فریش لائم", "Drinks", "drinks", 320,
    "Sweet or salted, your choice.",
    "350 ml", 1, "none", [], ["vegan", "vegetarian", "halal", "gluten_free"], 2, []],
  ["Gulab Jamun", "گلاب جامن", "Desserts", "drinks", 390,
    "Warm milk dumplings in rose-cardamom syrup.",
    "3 pieces", 1, "none", ["dairy", "gluten"], ["vegetarian", "halal"], 3, []],
  ["Kulfi Falooda", "قلفی فالودہ", "Desserts", "drinks", 590,
    "Pistachio kulfi with vermicelli, basil seeds and rose syrup.",
    "1 glass", 1, "none", ["dairy", "nuts"], ["vegetarian", "halal"], 4, []],
  ["Shahi Kheer", "شاہی کھیر", "Desserts", "drinks", 420,
    "Slow-cooked rice pudding with almonds, served chilled.",
    "1 bowl", 1, "none", ["dairy", "nuts"], ["vegetarian", "halal", "gluten_free"], 2, []],
];

export const menuItems: MenuItem[] = rows.map((r, i) => ({
  id: uid("d", i + 1),
  name: r[0],
  nameUr: r[1],
  categoryId: C[r[2]],
  stationId: S[r[3]],
  price: r[4],
  description: r[5],
  portion: r[6],
  serves: r[7],
  spice: r[8],
  allergens: r[9],
  dietaryTags: r[10],
  prepMinutes: r[11],
  upsellTags: r[12],
  imageUrl: null,
  isAvailable: true,
  isCombo: r[2] === "Deals",
}));

/** Combo contents (combo_components). */
export const comboComponents: { combo: string; component: string; quantity: number }[] = [
  { combo: "Family Feast Platter", component: "Chicken Karahi (Half)", quantity: 1 },
  { combo: "Family Feast Platter", component: "Seekh Kebab", quantity: 2 },
  { combo: "Family Feast Platter", component: "Chicken Tikka (Leg)", quantity: 4 },
  { combo: "Family Feast Platter", component: "Chicken Biryani", quantity: 1 },
  { combo: "Family Feast Platter", component: "Roghni Naan", quantity: 6 },
  { combo: "Karahi Date Night", component: "Chicken Karahi (Half)", quantity: 1 },
  { combo: "Karahi Date Night", component: "Roghni Naan", quantity: 2 },
  { combo: "Karahi Date Night", component: "Mint Margarita", quantity: 2 },
];
for (const item of menuItems) {
  const parts = comboComponents.filter((c) => c.combo === item.name);
  if (parts.length) item.comboComponents = parts.map((p) => ({ name: p.component, quantity: p.quantity }));
}

// Floor plan on a 6 x 4 grid.
const tableRows: [number, string, number, number, number, DiningTable["shape"]][] = [
  [1, "Main Hall", 2, 0, 0, "square"], [2, "Main Hall", 4, 1, 0, "square"], [3, "Main Hall", 4, 2, 0, "round"],
  [4, "Main Hall", 6, 3, 0, "round"], [5, "Main Hall", 4, 0, 1, "square"], [6, "Main Hall", 4, 1, 1, "square"],
  [7, "Family Hall", 8, 2, 1, "booth"], [8, "Family Hall", 6, 3, 1, "booth"], [9, "Family Hall", 10, 2, 2, "booth"],
  [10, "Terrace", 2, 0, 3, "round"], [11, "Terrace", 4, 1, 3, "round"], [12, "Terrace", 4, 2, 3, "round"],
];

export const tables: DiningTable[] = tableRows.map(([number, zone, seats, x, y, shape]) => ({
  id: uid("e", number),
  restaurantId: uid("a", 1),
  number,
  label: null,
  seats,
  zone,
  posX: x,
  posY: y,
  shape,
  // Demo tokens are predictable; production tokens come from the database default (random).
  qrToken: `demo-table-${number}`,
  status: "available",
}));

// ── Phase 2 demo data ────────────────────────────────────────────────────

/** Owner panel PIN for the demo restaurant. Change it from /super-admin before going live. */
export const DEMO_OWNER_PIN = "1234";

export const restaurantAccount = {
  status: "active" as const,
  plan: "premium" as const,
  ownerEmail: "owner@mezbaan.pk",
  allowedModules: ["ai", "loyalty", "games", "nfc_qr"] as Module[],
};

export const demoSettings: RestaurantSettings = {
  displayName: "Mezbaan",
  tagline: "Mehmaan nawazi, served fresh",
  logoUrl: null,
  brandColor: "#9f1239",
  accentColor: "#d97706",
  wifiSsid: restaurant.wifiSsid,
  wifiPassword: restaurant.wifiPassword,
  googleReviewUrl: "https://g.page/r/mezbaan-demo/review",
  instagramUrl: "https://instagram.com/mezbaan.demo",
  youtubeUrl: "https://youtube.com/@mezbaan.demo",
  facebookUrl: null,
  tiktokUrl: null,
  features: {
    wifi: true, loyalty: true, games: true, callWaiter: true, feedback: true,
    googleReview: true, social: true, onlinePayments: true,
  },
  loyaltyMode: "stamps",
  stampsRequired: 6,
  stampReward: "Free Kulfi Falooda",
  pointsPer100: 10,
  pointsRewardAt: 500,
  pointsReward: "Rs 500 off",
  tierSilverVisits: 5,
  tierGoldVisits: 15,
  tierSilverPerk: "5% off every visit",
  tierGoldPerk: "10% off + priority seating",
  stampCooldownHours: 12,
  // Lahore, Gulberg (demo). Geofence is off until the owner switches it on.
  geofenceEnabled: false,
  geofenceLat: 31.5204,
  geofenceLng: 74.3587,
  geofenceRadiusM: 100,
  geofenceBypass: false,
  payAtCounter: true,
  paymentMethods: ["jazzcash_wallet", "easypaisa_wallet", "card"],
  cardGateway: "jazzcash",
};
