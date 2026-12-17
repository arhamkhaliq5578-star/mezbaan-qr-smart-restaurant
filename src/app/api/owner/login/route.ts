import type { NextRequest } from "next/server";
import { getRepo } from "@/lib/data";
import { handle, HttpError, json, readJson } from "@/lib/server/http";
import { verifyPin } from "@/lib/server/pin";
import { cookieOptions, OWNER_COOKIE, signSession } from "@/lib/server/sessions";
import { ownerLoginSchema } from "@/lib/validation";

const attempts = new Map<string, { count: number; until: number }>();

/** Owner logs in with their restaurant's slug + the PIN the super admin gave them. */
export const POST = handle(async (req: NextRequest) => {
  const { slug, pin } = await readJson(req, ownerLoginSchema);
  const key = `${req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local"}:${slug}`;
  const a = attempts.get(key);
  if (a && a.count >= 5 && a.until > Date.now()) throw new HttpError("Too many attempts. Try again in a minute.", 429);

  const account = await getRepo().findAccountBySlug(slug);
  if (!account || !verifyPin(pin, account.ownerPinHash)) {
    attempts.set(key, { count: a && a.until > Date.now() ? a.count + 1 : 1, until: Date.now() + 60_000 });
    throw new HttpError("Wrong restaurant ID or PIN", 401);
  }
  if (account.status === "suspended") throw new HttpError("This restaurant is suspended. Contact Mezbaan support.", 403);
  attempts.delete(key);
  const res = json({ ok: true, restaurant: { id: account.id, name: account.name } });
  res.cookies.set(OWNER_COOKIE, await signSession(account.id, 60 * 60 * 24 * 7), cookieOptions(60 * 60 * 24 * 7));
  return res;
});

export const DELETE = handle(async () => {
  const res = json({ ok: true });
  res.cookies.delete(OWNER_COOKIE);
  return res;
});
