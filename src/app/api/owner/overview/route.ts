import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { maskPhone } from "@/lib/domain/loyalty";
import { handle, json, requireOwner } from "@/lib/server/http";

/** Everything the owner panel shows besides settings: menu, stats, members, feedback, table links. */
export const GET = handle(async (req: NextRequest) => {
  const rid = await requireOwner(req);
  const repo = getRepo();
  const [account, menu, stats, members, feedback, staff] = await Promise.all([
    repo.getAccount(rid), repo.getMenu(rid), repo.ownerStats(rid), repo.listMembers(rid, 50),
    repo.listFeedback(rid, 50), repo.getStaffView(rid),
  ]);
  return json({
    account: { id: account!.id, name: account!.name, slug: account!.slug, plan: account!.plan, allowedModules: account!.allowedModules },
    menu,
    stats,
    members: members.map((m) => ({ ...m, phone: maskPhone(m.phone) })),
    feedback,
    tables: staff.tables.map((t) => ({ id: t.id, number: t.number, qrToken: t.qrToken, zone: t.zone })),
  });
});
