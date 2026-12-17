// Phase 3: online payments. Pure types shared by server, repos and UI.

export const PAYMENT_METHODS = ["jazzcash_wallet", "easypaisa_wallet", "card"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, { label: string; hint: string }> = {
  jazzcash_wallet: { label: "JazzCash", hint: "Mobile wallet" },
  easypaisa_wallet: { label: "Easypaisa", hint: "Mobile wallet" },
  card: { label: "Debit / credit card", hint: "Visa, Mastercard" },
};

/** Real gateways a restaurant can connect. "demo" is a built-in simulator for demo mode. */
export const GATEWAYS = ["jazzcash", "easypaisa"] as const;
export type Gateway = (typeof GATEWAYS)[number];
export type AnyGateway = Gateway | "demo";
export type GatewayMode = "sandbox" | "live";

export type PaymentStatus = "pending" | "paid" | "failed" | "cancelled" | "expired";
export type OrderPaymentStatus = "unpaid" | "pending" | "paid";

export interface Payment {
  id: string;
  ref: string;
  restaurantId: string;
  sessionId: string;
  tableId: string | null;
  method: PaymentMethod | "cash";
  gateway: AnyGateway;
  mode: GatewayMode | "demo";
  status: PaymentStatus;
  amount: number;
  orderIds: string[];
  gatewayTxnId: string | null;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
}

/** What the guest sees in the "Pay bill" sheet. */
export interface Bill {
  sessionId: string | null;
  /** Approved orders not yet paid. */
  due: number;
  dueOrders: { id: string; orderNumber: number; total: number }[];
  paid: number;
  /** Orders still waiting for staff approval (not billable yet). */
  awaitingApproval: number;
  pending: Pick<Payment, "ref" | "method" | "amount" | "createdAt"> | null;
}

/** Credentials each restaurant pastes into its owner panel. */
export interface JazzCashCredentials { merchantId: string; password: string; integritySalt: string }
export interface EasypaisaCredentials {
  storeId: string;
  hashKey: string;
  /** For the transaction inquiry API, used to confirm every payment server-to-server. */
  username: string;
  password: string;
  accountNum: string;
}
export type GatewayCredentials = { jazzcash: JazzCashCredentials; easypaisa: EasypaisaCredentials };

/** Safe summary for the owner panel (no secrets). */
export interface PaymentAccountSummary { gateway: Gateway; mode: GatewayMode; updatedAt: string; idHint: string }

/** Which gateway handles each method for a restaurant. */
export function gatewayFor(method: PaymentMethod, cardGateway: Gateway): Gateway {
  if (method === "jazzcash_wallet") return "jazzcash";
  if (method === "easypaisa_wallet") return "easypaisa";
  return cardGateway;
}
