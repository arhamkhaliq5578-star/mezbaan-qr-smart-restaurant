import { gatewayFor, type Gateway, type PaymentMethod } from "@/lib/payments/types";

export const MODULES = ["ai", "loyalty", "games", "nfc_qr"] as const;
export type Module = (typeof MODULES)[number];
export const MODULE_LABEL: Record<Module, string> = {
  ai: "AI concierge", loyalty: "Loyalty", games: "Mini-games", nfc_qr: "NFC / QR analytics",
};

export const PLANS = ["free", "pro", "premium"] as const;
export type Plan = (typeof PLANS)[number];
export type RestaurantStatus = "active" | "suspended";

export const FEATURES = [
  "wifi", "loyalty", "games", "callWaiter", "feedback", "googleReview", "social", "onlinePayments",
] as const;
export type Feature = (typeof FEATURES)[number];
export const FEATURE_LABEL: Record<Feature, { label: string; hint: string }> = {
  wifi: { label: "Wi-Fi card", hint: "One-tap Wi-Fi name and password" },
  loyalty: { label: "Loyalty program", hint: "Stamp card, points or tiers" },
  games: { label: "Mini-games", hint: "Trivia while guests wait" },
  callWaiter: { label: "Call waiter", hint: "Water, cutlery, bill, help" },
  feedback: { label: "Anonymous feedback", hint: "Private notes to the owner" },
  googleReview: { label: "Google review link", hint: "Send happy guests to Google" },
  social: { label: "Social links", hint: "Instagram, YouTube, Facebook, TikTok" },
  onlinePayments: { label: "Online payments", hint: "JazzCash, Easypaisa and cards from the table" },
};
/** Features that need a premium module the super admin has enabled. */
export const FEATURE_MODULE: Partial<Record<Feature, Module>> = { loyalty: "loyalty", games: "games" };

export type LoyaltyMode = "stamps" | "points" | "tiers";

export interface RestaurantSettings {
  displayName: string | null;
  tagline: string | null;
  logoUrl: string | null;
  brandColor: string;
  accentColor: string;
  wifiSsid: string | null;
  wifiPassword: string | null;
  googleReviewUrl: string | null;
  instagramUrl: string | null;
  youtubeUrl: string | null;
  facebookUrl: string | null;
  tiktokUrl: string | null;
  features: Record<Feature, boolean>;
  loyaltyMode: LoyaltyMode;
  stampsRequired: number;
  stampReward: string;
  pointsPer100: number;
  pointsRewardAt: number;
  pointsReward: string;
  tierSilverVisits: number;
  tierGoldVisits: number;
  tierSilverPerk: string;
  tierGoldPerk: string;
  stampCooldownHours: number;
  geofenceEnabled: boolean;
  geofenceLat: number | null;
  geofenceLng: number | null;
  geofenceRadiusM: number;
  geofenceBypass: boolean;
  /** Phase 3: guests may ask to pay at the counter (cash/card machine). */
  payAtCounter: boolean;
  /** Phase 3: online methods the owner offers (needs features.onlinePayments + gateway keys). */
  paymentMethods: PaymentMethod[];
  /** Phase 3: which connected gateway takes card payments. */
  cardGateway: Gateway;
}

export const DEFAULT_SETTINGS: RestaurantSettings = {
  displayName: null, tagline: null, logoUrl: null, brandColor: "#9f1239", accentColor: "#d97706",
  wifiSsid: null, wifiPassword: null, googleReviewUrl: null, instagramUrl: null, youtubeUrl: null,
  facebookUrl: null, tiktokUrl: null,
  features: {
    wifi: true, loyalty: false, games: false, callWaiter: true, feedback: true,
    googleReview: false, social: false, onlinePayments: false,
  },
  loyaltyMode: "stamps", stampsRequired: 8, stampReward: "Free dessert", pointsPer100: 10, pointsRewardAt: 500,
  pointsReward: "Rs 500 off", tierSilverVisits: 5, tierGoldVisits: 15, tierSilverPerk: "5% off every visit",
  tierGoldPerk: "10% off + priority seating", stampCooldownHours: 12,
  geofenceEnabled: false, geofenceLat: null, geofenceLng: null, geofenceRadiusM: 100, geofenceBypass: false,
  payAtCounter: true, paymentMethods: ["jazzcash_wallet", "easypaisa_wallet", "card"], cardGateway: "jazzcash",
};

export interface PlatformRestaurant {
  id: string;
  name: string;
  slug: string;
  status: RestaurantStatus;
  plan: Plan;
  ownerEmail: string | null;
  hasOwnerPin: boolean;
  allowedModules: Module[];
  createdAt: string;
  stats: { tables: number; activeTables: number; loyaltyMembers: number; ordersToday: number; scansNfc: number; scansQr: number };
}

export interface LoyaltyMember {
  id: string;
  restaurantId: string;
  phone: string;
  name: string;
  cardCode: string;
  stamps: number;
  points: number;
  visits: number;
  rewardsRedeemed: number;
  lastStampAt: string | null;
  createdAt: string;
}

export interface Feedback {
  id: string;
  tableNumber: number | null;
  rating: number | null;
  category: "food" | "service" | "cleanliness" | "price" | "general";
  message: string;
  createdAt: string;
}

export interface OwnerStats {
  loyaltyMembers: number;
  visitsLast30d: number;
  rewardsRedeemed: number;
  scansNfc: number;
  scansQr: number;
  feedbackCount: number;
}

/** A feature is live only if the owner switched it on AND the platform allows its module. */
export function effectiveFeatures(s: RestaurantSettings, allowed: Module[]): Record<Feature, boolean> {
  const out = { ...s.features };
  for (const f of FEATURES) {
    const mod = FEATURE_MODULE[f];
    if (mod && !allowed.includes(mod)) out[f] = false;
  }
  if (!s.wifiSsid) out.wifi = false;
  if (!s.googleReviewUrl) out.googleReview = false;
  if (![s.instagramUrl, s.youtubeUrl, s.facebookUrl, s.tiktokUrl].some(Boolean)) out.social = false;
  return out;
}

/** What the guest hub receives: no internal fields. */
export interface PublicHub {
  restaurantId: string;
  name: string;
  tagline: string | null;
  logoUrl: string | null;
  brandColor: string;
  accentColor: string;
  features: Record<Feature, boolean>;
  wifi: { ssid: string; password: string | null } | null;
  links: { googleReview: string | null; instagram: string | null; youtube: string | null; facebook: string | null; tiktok: string | null };
  loyalty: Pick<RestaurantSettings,
    "loyaltyMode" | "stampsRequired" | "stampReward" | "pointsPer100" | "pointsRewardAt" | "pointsReward" |
    "tierSilverVisits" | "tierGoldVisits" | "tierSilverPerk" | "tierGoldPerk" | "stampCooldownHours"> | null;
  geofence: { enabled: boolean; bypass: boolean; lat: number | null; lng: number | null; radiusM: number };
  /** Phase 3: how this table can pay. `online` lists only methods whose gateway is connected. */
  payments: { counter: boolean; online: PaymentMethod[] };
}

/** Online methods a guest can actually use: switched on, offered, and the gateway is connected. */
export function onlineMethods(s: RestaurantSettings, connected: readonly string[]): PaymentMethod[] {
  if (!s.features.onlinePayments) return [];
  return s.paymentMethods.filter((m) => connected.includes(gatewayFor(m, s.cardGateway)));
}

export function toPublicHub(
  restaurantId: string, name: string, s: RestaurantSettings, allowed: Module[], connectedGateways: readonly string[] = [],
): PublicHub {
  const f = effectiveFeatures(s, allowed);
  return {
    restaurantId,
    name: s.displayName || name,
    tagline: s.tagline,
    logoUrl: s.logoUrl,
    brandColor: s.brandColor,
    accentColor: s.accentColor,
    features: f,
    wifi: f.wifi && s.wifiSsid ? { ssid: s.wifiSsid, password: s.wifiPassword } : null,
    links: {
      googleReview: f.googleReview ? s.googleReviewUrl : null,
      instagram: f.social ? s.instagramUrl : null,
      youtube: f.social ? s.youtubeUrl : null,
      facebook: f.social ? s.facebookUrl : null,
      tiktok: f.social ? s.tiktokUrl : null,
    },
    loyalty: f.loyalty
      ? {
          loyaltyMode: s.loyaltyMode, stampsRequired: s.stampsRequired, stampReward: s.stampReward,
          pointsPer100: s.pointsPer100, pointsRewardAt: s.pointsRewardAt, pointsReward: s.pointsReward,
          tierSilverVisits: s.tierSilverVisits, tierGoldVisits: s.tierGoldVisits, tierSilverPerk: s.tierSilverPerk,
          tierGoldPerk: s.tierGoldPerk, stampCooldownHours: s.stampCooldownHours,
        }
      : null,
    geofence: {
      enabled: s.geofenceEnabled, bypass: s.geofenceBypass, lat: s.geofenceLat, lng: s.geofenceLng, radiusM: s.geofenceRadiusM,
    },
    payments: { counter: s.payAtCounter, online: onlineMethods(s, connectedGateways) },
  };
}

export const geofenceOf = (s: RestaurantSettings) => ({
  enabled: s.geofenceEnabled, bypass: s.geofenceBypass, lat: s.geofenceLat, lng: s.geofenceLng, radiusM: s.geofenceRadiusM,
});
