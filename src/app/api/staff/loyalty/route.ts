import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { maskPhone, normalizePhone, rewardProgress } from "@/lib/domain/loyalty";
import { publish } from "@/lib/realtime/server";
import { handle, HttpError, json, readJson, requireStaff } from "@/lib/server/http";
import { staffLoyaltySchema } from "@/lib/validation";

/** Staff scan a guest's personal QR (or type their phone) to look up, stamp or redeem. */
export const POST = handle(async (req: NextRequest) => {
  const rid = await requireStaff(req);
  const { query, action, spend } = await readJson(req, staffLoyaltySchema);
  const repo = getRepo();
  const code = query.replace(/\s/g, "").toUpperCase();
  const phone = normalizePhone(query);
  const member =
    (/^MZ[0-9A-F]{12}$/.test(code) ? await repo.findMember(rid, { code }) : null) ??
    (phone ? await repo.findMember(rid, { phone }) : null);
  if (!member) throw new HttpError("No rewards card matches that code or phone number", 404);

  const updated =
    action === "stamp" ? await repo.loyaltyVisit(member.id, /^MZ/.test(code) ? "staff_scan" : "phone", null, spend ?? 0)
    : action === "redeem" ? await repo.loyaltyRedeem(member.id)
    : member;
  if (action !== "lookup") await publish(rid, { tableId: null, kind: "loyalty" });
  const settings = await repo.getSettings(rid);
  return json({ member: { ...updated, phone: maskPhone(updated.phone) }, progress: rewardProgress(updated, settings) });
});
