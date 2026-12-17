import { maskPhone } from "@/lib/domain/loyalty";
import type { LoyaltyMember } from "@/lib/domain/settings";

/** What a guest's phone gets back: masked phone, no internal ids. */
export const publicMember = (m: LoyaltyMember) => ({
  name: m.name,
  phone: maskPhone(m.phone),
  cardCode: m.cardCode,
  stamps: m.stamps,
  points: m.points,
  visits: m.visits,
  rewardsRedeemed: m.rewardsRedeemed,
  lastStampAt: m.lastStampAt,
});
export type PublicMember = ReturnType<typeof publicMember>;
