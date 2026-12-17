import type {
  CartLine, DiningTable, GuestView, ItemStatus, Menu, StaffView, WaiterCallStatus, WaiterCallType,
} from "@/lib/domain/types";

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
  getMenu(): Promise<Menu>;
  /** Resolves a QR code (table number + secret token). Null if they don't match. */
  findTable(number: number, token: string): Promise<DiningTable | null>;
  openSession(tableId: string): Promise<string>;
  getGuestView(tableId: string): Promise<GuestView>;
  getStaffView(): Promise<StaffView>;
  placeOrder(tableId: string, lines: CartLine[], notes?: string): Promise<{ orderId: string }>;
  approveOrder(orderId: string, etaMinutes: number): Promise<void>;
  cancelOrder(orderId: string): Promise<void>;
  advanceItem(itemId: string, to: ItemStatus): Promise<void>;
  createCall(tableId: string, type: WaiterCallType, note?: string): Promise<{ callId: string }>;
  updateCall(callId: string, status: Exclude<WaiterCallStatus, "open">): Promise<void>;
  closeTable(tableId: string): Promise<void>;
  /** Which table an order item or call belongs to (for real-time pings). */
  tableOf(ref: { orderId?: string; itemId?: string; callId?: string }): Promise<string | null>;
}
