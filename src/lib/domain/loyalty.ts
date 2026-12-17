import type { LoyaltyMember, RestaurantSettings } from "./settings";

/**
 * Normalises a phone number to E.164. Pakistani local formats (03xx…, 3xx…, 923xx…, 0092…)
 * become +92…; numbers already starting with + or 00 keep their country code.
 * Returns null when the result isn't a plausible phone number.
 */
export function normalizePhone(input: string, defaultCountry = "92"): string | null {
  const raw = input.trim();
  let digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  if (raw.startsWith("+")) {
    // already international
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    digits = defaultCountry + digits.slice(1);
  } else if (defaultCountry === "92" && digits.length === 10 && digits.startsWith("3")) {
    digits = "92" + digits;
  }
  if (digits.startsWith("92") && !/^923\d{9}$/.test(digits) && !/^92[1-9]\d{8,9}$/.test(digits)) return null;
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

/** For screens: +923001234567 -> +92 300 ***4567 */
export function maskPhone(e164: string): string {
  return e164.length > 8 ? `${e164.slice(0, 3)} ${e164.slice(3, 6)} ***${e164.slice(-4)}` : e164;
}

/** Mirrors the cooldown in loyalty_add_visit(). */
export function cooldownRemainingMs(lastStampAt: string | null, cooldownHours: number, now: number): number {
  if (!lastStampAt || cooldownHours <= 0) return 0;
  return Math.max(0, new Date(lastStampAt).getTime() + cooldownHours * 3_600_000 - now);
}

export function visitDelta(settings: Pick<RestaurantSettings, "loyaltyMode" | "pointsPer100">, spend = 0) {
  return settings.loyaltyMode === "points"
    ? { stamps: 0, points: Math.max(0, Math.floor(spend / 100) * settings.pointsPer100) }
    : { stamps: 1, points: 0 };
}

export type Tier = "member" | "silver" | "gold";
export function tierOf(visits: number, s: Pick<RestaurantSettings, "tierSilverVisits" | "tierGoldVisits">): Tier {
  if (visits >= s.tierGoldVisits) return "gold";
  if (visits >= s.tierSilverVisits) return "silver";
  return "member";
}

/** Progress toward the next reward, for the rewards card. */
export function rewardProgress(m: Pick<LoyaltyMember, "stamps" | "points" | "visits">, s: RestaurantSettings) {
  switch (s.loyaltyMode) {
    case "points":
      return { current: m.points, target: s.pointsRewardAt, reward: s.pointsReward, ready: m.points >= s.pointsRewardAt };
    case "tiers": {
      const tier = tierOf(m.visits, s);
      const target = tier === "member" ? s.tierSilverVisits : s.tierGoldVisits;
      const reward = tier === "member" ? s.tierSilverPerk : s.tierGoldPerk;
      return { current: m.visits, target, reward, ready: tier === "gold", tier };
    }
    default:
      return { current: m.stamps, target: s.stampsRequired, reward: s.stampReward, ready: m.stamps >= s.stampsRequired };
  }
}
