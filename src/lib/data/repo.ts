import type {
  Feature, Feedback, LoyaltyMember, Module, OwnerStats, Plan, PlatformRestaurant, RestaurantSettings, RestaurantStatus,
} from "@/lib/domain/settings";
import type {
  Allergen, DietaryTag, SpiceLevel,
  CartLine, DiningTable, GuestView, ItemStatus, Menu, StaffView, WaiterCallStatus, WaiterCallType,
} from "@/lib/domain/types";
import type {
  AnyGateway, Bill, Gateway, GatewayMode, Payment, PaymentAccountSummary, PaymentMethod, PaymentStatus,
} from "@/lib/payments/types";

/** Thrown for expected failures; API routes turn it into a JSON error with this HTTP status. */
export class DomainError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 404 | 409 = 400) {
    super(message);
    this.name = "DomainError";
  }
}

/**
 * Everything the app needs from storage. Two implementations:
 *  - SupabaseRepo: production, Postgres functions in supabase/migrations do the work.
 *  - MemoryRepo:   demo mode when Supabase isn't configured; same rules, in memory.
 */
export interface Repo {
  readonly kind: "supabase" | "memory";
  restaurantId(): Promise<string>;
  /** Defaults to this deployment's restaurant (MEZBAAN_RESTAURANT_SLUG). */
  getMenu(restaurantId?: string): Promise<Menu>;
  /** Resolves a QR/NFC link (table number + secret token, unique across restaurants). Null if they don't match. */
  findTable(number: number, token: string): Promise<DiningTable | null>;
  openSession(tableId: string): Promise<string>;
  getGuestView(tableId: string): Promise<GuestView>;
  getStaffView(restaurantId?: string): Promise<StaffView>;
  placeOrder(tableId: string, lines: CartLine[], notes?: string): Promise<{ orderId: string }>;
  approveOrder(orderId: string, etaMinutes: number): Promise<void>;
  cancelOrder(orderId: string): Promise<void>;
  advanceItem(itemId: string, to: ItemStatus): Promise<void>;
  createCall(tableId: string, type: WaiterCallType, note?: string): Promise<{ callId: string }>;
  updateCall(callId: string, status: Exclude<WaiterCallStatus, "open">): Promise<void>;
  closeTable(tableId: string): Promise<void>;
  /** Which table an order item or call belongs to (for real-time pings). */
  tableOf(ref: { orderId?: string; itemId?: string; callId?: string }): Promise<string | null>;

  // ── Phase 2: platform (super admin) ─────────────────────────────────────
  listRestaurants(): Promise<PlatformRestaurant[]>;
  getAccount(restaurantId: string): Promise<RestaurantAccount | null>;
  findAccountBySlug(slug: string): Promise<RestaurantAccount | null>;
  createRestaurant(input: NewRestaurant): Promise<{ id: string }>;
  updateRestaurant(id: string, patch: RestaurantPatch): Promise<void>;
  restaurantOfTable(tableId: string): Promise<string | null>;

  // ── Phase 2: owner settings & menu editing ──────────────────────────────
  getSettings(restaurantId: string): Promise<RestaurantSettings>;
  updateSettings(restaurantId: string, patch: SettingsPatch): Promise<RestaurantSettings>;
  saveCategory(restaurantId: string, input: CategoryInput): Promise<{ id: string }>;
  deleteCategory(restaurantId: string, id: string): Promise<void>;
  saveMenuItem(restaurantId: string, input: MenuItemInput): Promise<{ id: string }>;
  deleteMenuItem(restaurantId: string, id: string): Promise<void>;

  // ── Phase 2: loyalty, feedback, scan tracking ───────────────────────────
  loyaltySignup(restaurantId: string, phone: string, name: string): Promise<LoyaltyMember>;
  findMember(restaurantId: string, by: { phone?: string; code?: string; id?: string }): Promise<LoyaltyMember | null>;
  /** Throws DomainError 409 inside the cooldown window. */
  loyaltyVisit(memberId: string, source: LoyaltySource, tableId?: string | null, spend?: number): Promise<LoyaltyMember>;
  loyaltyRedeem(memberId: string): Promise<LoyaltyMember>;
  listMembers(restaurantId: string, limit?: number): Promise<LoyaltyMember[]>;
  ownerStats(restaurantId: string): Promise<OwnerStats>;
  addFeedback(restaurantId: string, input: FeedbackInput): Promise<void>;
  listFeedback(restaurantId: string, limit?: number): Promise<Feedback[]>;
  recordScan(restaurantId: string, tableId: string, source: ScanSource): Promise<void>;

  // ── Phase 3: online payments ────────────────────────────────────────────
  /** Approved, unpaid orders of the table's open sitting. */
  getTableById(tableId: string): Promise<DiningTable | null>;
  getBill(tableId: string): Promise<Bill>;
  /** Locks the current bill into a pending payment (cancels an older unfinished attempt). */
  startPayment(input: StartPaymentInput): Promise<Payment>;
  getPayment(ref: string): Promise<Payment | null>;
  /** Idempotent. 'paid' needs a matching amount; returns whether anything changed. */
  settlePayment(ref: string, outcome: PaymentOutcome): Promise<{ payment: Payment; changed: boolean }>;
  /** False if this exact event was already recorded (duplicate webhook). */
  logPaymentEvent(event: PaymentEventInput): Promise<boolean>;
  listPayments(restaurantId: string, limit?: number): Promise<Payment[]>;
  /** Pending payments older than `olderThanMs`, across restaurants (for the re-check job). */
  listStalePayments(olderThanMs: number, limit?: number): Promise<Payment[]>;
  getPaymentAccount(restaurantId: string, gateway: Gateway): Promise<{ mode: GatewayMode; credentialsEnc: string } | null>;
  savePaymentAccount(restaurantId: string, gateway: Gateway, mode: GatewayMode, credentialsEnc: string | null): Promise<void>;
  listPaymentAccounts(restaurantId: string): Promise<(Omit<PaymentAccountSummary, "idHint"> & { credentialsEnc: string })[]>;
}

export interface StartPaymentInput {
  tableId: string;
  method: PaymentMethod;
  gateway: AnyGateway;
  mode: GatewayMode | "demo";
  ref: string;
}
export interface PaymentOutcome {
  status: Exclude<PaymentStatus, "pending"> | "pending";
  gatewayTxnId?: string | null;
  /** Amount the gateway says it collected (rupees). Null = not reported. */
  amount?: number | null;
  reason?: string | null;
}
export interface PaymentEventInput {
  gateway: AnyGateway;
  eventKey: string;
  ref: string | null;
  signatureOk: boolean;
  payload: Record<string, unknown>;
}

export type SettingsPatch = Partial<Omit<RestaurantSettings, "features">> & { features?: Partial<Record<Feature, boolean>> };
export type LoyaltySource = "staff_scan" | "phone" | "self" | "admin";
export type ScanSource = "nfc" | "qr" | "link";

export interface RestaurantAccount {
  id: string;
  name: string;
  slug: string;
  status: RestaurantStatus;
  plan: Plan;
  ownerEmail: string | null;
  ownerPinHash: string | null;
  allowedModules: Module[];
}

export interface NewRestaurant {
  name: string;
  slug: string;
  ownerEmail?: string | null;
  plan: Plan;
  allowedModules: Module[];
  ownerPin?: string;
  tableCount: number;
}
export type RestaurantPatch = Partial<Omit<NewRestaurant, "tableCount" | "slug">> & { status?: RestaurantStatus };

export interface CategoryInput { id?: string; name: string; nameUr?: string | null; sortOrder?: number }
export interface MenuItemInput {
  id?: string;
  categoryId: string;
  stationId: string;
  name: string;
  nameUr?: string | null;
  description: string;
  imageUrl?: string | null;
  price: number;
  portion?: string | null;
  serves: number;
  spice: SpiceLevel;
  allergens: Allergen[];
  dietaryTags: DietaryTag[];
  prepMinutes: number;
  isAvailable: boolean;
}
export interface FeedbackInput {
  tableId: string | null;
  rating: number | null;
  category: Feedback["category"];
  message: string;
}
