import { z } from "zod";
import { normalizePhone } from "@/lib/domain/loyalty";
import { MODULES, PLANS } from "@/lib/domain/settings";
import { GATEWAYS, PAYMENT_METHODS } from "@/lib/payments/types";
import { ALLERGENS, DIETARY_TAGS, ITEM_STATUSES, SPICE_LEVELS, WAITER_CALL_TYPES } from "@/lib/domain/types";

export const uuid = z.uuid();

export const cartLineSchema = z.object({
  menuItemId: z.uuid(),
  quantity: z.number().int().min(1, "Quantity must be at least 1").max(50, "Max 50 per item"),
  notes: z.string().trim().max(200, "Keep notes under 200 characters").optional(),
});

export const placeOrderSchema = z.object({
  lines: z.array(cartLineSchema).min(1, "Your cart is empty").max(40, "Too many items in one order"),
  notes: z.string().trim().max(500, "Keep notes under 500 characters").optional(),
});

export const waiterCallSchema = z.object({
  type: z.enum(WAITER_CALL_TYPES),
  note: z.string().trim().max(200, "Keep notes under 200 characters").optional(),
});

export const advanceItemSchema = z.object({ to: z.enum(ITEM_STATUSES).exclude(["pending", "cancelled"]) });
export const updateCallSchema = z.object({ status: z.enum(["acknowledged", "resolved"]) });
export const staffLoginSchema = z.object({ pin: z.string().trim().min(4).max(12) });

/** Human-readable first error message. */
export const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Invalid request";

// ── Phase 2 ────────────────────────────────────────────────────────────────

const httpsUrl = z.union([z.literal("").transform(() => null), z.url({ protocol: /^https$/, error: "Links must start with https://" })]).nullable();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour");
const shortText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable();

export const phoneSchema = z.string().transform((v, ctx) => {
  const p = normalizePhone(v);
  if (!p) {
    ctx.addIssue({ code: "custom", message: "Enter a valid mobile number, e.g. 0300 1234567" });
    return z.NEVER;
  }
  return p;
});

export const scanSchema = z.object({ source: z.enum(["nfc", "qr", "link"]).catch("link") });
export const loyaltySignupSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().min(1, "Enter your name").max(60, "Name is too long"),
});
export const loyaltyStampSchema = z.object({ code: z.string().trim().max(20).optional(), phone: phoneSchema.optional() })
  .refine((v) => v.code || v.phone, "Enter a phone number or card code");
export const staffLoyaltySchema = z.object({
  query: z.string().trim().min(3, "Scan the card or type a phone number").max(40),
  action: z.enum(["lookup", "stamp", "redeem"]),
  spend: z.number().min(0).max(10_000_000).optional(),
});
export const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5).nullable().optional(),
  category: z.enum(["food", "service", "cleanliness", "price", "general"]).default("general"),
  message: z.string().trim().min(3, "Tell us a little more").max(1000, "Keep it under 1000 characters"),
});

export const settingsPatchSchema = z.object({
  displayName: shortText(60),
  tagline: shortText(120),
  logoUrl: z.string().max(300_000, "Logo is too large").refine((v) => !v || /^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(v), "Upload a PNG, JPG or WebP logo").transform((v) => v || null).nullable(),
  brandColor: hex,
  accentColor: hex,
  wifiSsid: shortText(64),
  wifiPassword: shortText(64),
  googleReviewUrl: httpsUrl,
  instagramUrl: httpsUrl,
  youtubeUrl: httpsUrl,
  facebookUrl: httpsUrl,
  tiktokUrl: httpsUrl,
  features: z.object({
    wifi: z.boolean(), loyalty: z.boolean(), games: z.boolean(), callWaiter: z.boolean(), feedback: z.boolean(),
    googleReview: z.boolean(), social: z.boolean(), onlinePayments: z.boolean(),
  }).partial(),
  loyaltyMode: z.enum(["stamps", "points", "tiers"]),
  stampsRequired: z.number().int().min(2, "At least 2 stamps").max(50),
  stampReward: z.string().trim().min(1, "Describe the reward").max(80),
  pointsPer100: z.number().int().min(1).max(1000),
  pointsRewardAt: z.number().int().min(1),
  pointsReward: z.string().trim().min(1, "Describe the reward").max(80),
  tierSilverVisits: z.number().int().min(1),
  tierGoldVisits: z.number().int().min(2),
  tierSilverPerk: z.string().trim().min(1).max(80),
  tierGoldPerk: z.string().trim().min(1).max(80),
  stampCooldownHours: z.number().int().min(0).max(720),
  geofenceEnabled: z.boolean(),
  geofenceLat: z.number().min(-90).max(90).nullable(),
  geofenceLng: z.number().min(-180).max(180).nullable(),
  geofenceRadiusM: z.number().int().min(20, "Minimum radius is 20 m").max(1000, "Maximum radius is 1000 m"),
  geofenceBypass: z.boolean(),
  payAtCounter: z.boolean(),
  paymentMethods: z.array(z.enum(PAYMENT_METHODS)).max(PAYMENT_METHODS.length),
  cardGateway: z.enum(GATEWAYS),
}).partial();

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Name the category").max(40),
  nameUr: shortText(40).optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

export const menuItemSchema = z.object({
  categoryId: z.uuid({ error: "Pick a category" }),
  stationId: z.uuid({ error: "Pick a kitchen station" }),
  name: z.string().trim().min(1, "Name the dish").max(80),
  nameUr: shortText(80).optional(),
  description: z.string().trim().max(500).default(""),
  imageUrl: z.string().max(300_000).refine((v) => !v || /^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(v), "Use an https image link or upload a photo").transform((v) => v || null).nullable().optional(),
  price: z.number({ error: "Enter a price" }).min(0, "Price can't be negative").max(1_000_000),
  portion: shortText(40).optional(),
  serves: z.number().int().min(1).max(30).default(1),
  spice: z.enum(SPICE_LEVELS),
  allergens: z.array(z.enum(ALLERGENS)).default([]),
  dietaryTags: z.array(z.enum(DIETARY_TAGS)).default([]),
  prepMinutes: z.number().int().min(1).max(180).default(10),
  isAvailable: z.boolean().default(true),
});

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/, "Use 3-40 lowercase letters, numbers or dashes");
const pin = z.string().regex(/^\d{4,12}$/, "PIN must be 4-12 digits");
export const newRestaurantSchema = z.object({
  name: z.string().trim().min(2, "Enter the restaurant name").max(60),
  slug,
  ownerEmail: z.union([z.literal("").transform(() => null), z.email("Enter a valid email")]).nullable().optional(),
  plan: z.enum(PLANS),
  allowedModules: z.array(z.enum(MODULES)).default([]),
  ownerPin: pin,
  tableCount: z.number().int().min(1, "At least 1 table").max(200),
});
export const restaurantPatchSchema = z.object({
  name: z.string().trim().min(2).max(60),
  status: z.enum(["active", "suspended"]),
  plan: z.enum(PLANS),
  ownerEmail: z.union([z.literal("").transform(() => null), z.email("Enter a valid email")]).nullable(),
  allowedModules: z.array(z.enum(MODULES)),
  ownerPin: pin,
}).partial();
export const ownerLoginSchema = z.object({ slug, pin });
export const superLoginSchema = z.object({ password: z.string().min(1).max(200) });

// ── Phase 3: payments ──────────────────────────────────────────────────────
export const startPaymentSchema = z.object({ method: z.enum(PAYMENT_METHODS) });
const cred = (label: string, max = 200) => z.string().trim().min(1, `Enter the ${label}`).max(max);
export const paymentAccountSchema = z.discriminatedUnion("gateway", [
  z.object({
    gateway: z.literal("jazzcash"),
    mode: z.enum(["sandbox", "live"]),
    credentials: z.object({
      merchantId: cred("Merchant ID", 40), password: cred("password", 100), integritySalt: cred("Integrity Salt", 100),
    }).partial(),
  }),
  z.object({
    gateway: z.literal("easypaisa"),
    mode: z.enum(["sandbox", "live"]),
    credentials: z.object({
      storeId: cred("Store ID", 40), hashKey: cred("Hash Key", 100), username: cred("API username", 100),
      password: cred("API password", 100), accountNum: cred("merchant account number", 40),
    }).partial(),
  }),
]);
