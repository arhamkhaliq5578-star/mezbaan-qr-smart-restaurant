// Domain types shared by the server, the UI and tests.
// They mirror supabase/migrations/0001_core_schema.sql (snake_case columns -> camelCase).

export const TABLE_STATUSES = [
  "available",
  "ordering",
  "waiting_for_food",
  "eating",
  "needs_help",
  "bill_requested",
] as const;
export type TableStatus = (typeof TABLE_STATUSES)[number];

export const ORDER_STATUSES = [
  "awaiting_approval",
  "sent_to_kitchen",
  "cooking",
  "ready",
  "served",
  "paid",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ITEM_STATUSES = ["pending", "cooking", "ready", "served", "cancelled"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const WAITER_CALL_TYPES = ["water", "cutlery", "napkins", "bill", "help"] as const;
export type WaiterCallType = (typeof WAITER_CALL_TYPES)[number];
export type WaiterCallStatus = "open" | "acknowledged" | "resolved";

export const SPICE_LEVELS = ["none", "mild", "medium", "hot", "extra_hot"] as const;
export type SpiceLevel = (typeof SPICE_LEVELS)[number];

export const ALLERGENS = [
  "gluten", "dairy", "nuts", "peanuts", "egg", "soy", "fish", "shellfish", "sesame", "mustard",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const DIETARY_TAGS = ["vegetarian", "vegan", "halal", "gluten_free", "high_protein", "kids"] as const;
export type DietaryTag = (typeof DIETARY_TAGS)[number];

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  currency: string;
  taxRate: number;
  serviceRate: number;
  wifiSsid: string | null;
  wifiPassword: string | null;
}

export interface KitchenStation {
  id: string;
  code: string;
  name: string;
  parallelCapacity: number;
  color: string;
}

export interface MenuCategory {
  id: string;
  name: string;
  nameUr: string | null;
  sortOrder: number;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  stationId: string;
  name: string;
  nameUr: string | null;
  description: string;
  imageUrl: string | null;
  price: number;
  portion: string | null;
  serves: number;
  spice: SpiceLevel;
  allergens: Allergen[];
  dietaryTags: DietaryTag[];
  prepMinutes: number;
  isAvailable: boolean;
  isCombo: boolean;
  upsellTags: string[];
  comboComponents?: { name: string; quantity: number }[];
}

export interface DiningTable {
  id: string;
  restaurantId: string;
  number: number;
  label: string | null;
  seats: number;
  zone: string;
  posX: number;
  posY: number;
  shape: "square" | "round" | "booth";
  qrToken: string;
  status: TableStatus;
}

export interface TableSession {
  id: string;
  tableId: string;
  openedAt: string;
  closedAt: string | null;
}

export interface OrderItem {
  id: string;
  orderId: string;
  menuItemId: string;
  stationId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  notes: string | null;
  status: ItemStatus;
  prepMinutes: number;
  startedAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
}

export interface Order {
  id: string;
  tableId: string;
  tableNumber: number;
  sessionId: string;
  orderNumber: number;
  status: OrderStatus;
  notes: string | null;
  subtotal: number;
  tax: number;
  serviceCharge: number;
  total: number;
  etaAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  /** Phase 3: online/counter payment state of this order. */
  paymentStatus: "unpaid" | "pending" | "paid";
  items: OrderItem[];
}

export interface WaiterCall {
  id: string;
  tableId: string;
  tableNumber: number;
  type: WaiterCallType;
  note: string | null;
  status: WaiterCallStatus;
  createdAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface Menu {
  restaurant: Restaurant;
  stations: KitchenStation[];
  categories: MenuCategory[];
  items: MenuItem[];
}

/** What a guest's phone sees: only its own table. */
export interface GuestView {
  table: Pick<DiningTable, "id" | "number" | "label" | "zone" | "seats" | "status">;
  sessionId: string | null;
  orders: Order[];
  calls: WaiterCall[];
  serverTime: string;
}

/** What staff screens (floor map, kitchen) see. */
export interface StaffView {
  restaurant: Restaurant;
  stations: KitchenStation[];
  tables: (DiningTable & { sessionOpenedAt: string | null })[];
  orders: Order[];
  calls: WaiterCall[];
  serverTime: string;
}

export interface CartLine {
  menuItemId: string;
  quantity: number;
  notes?: string;
}
