import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { handle, HttpError, json, readJson } from "@/lib/server/http";
import { cookieOptions, signSession, SUPER_COOKIE, superAdminMode } from "@/lib/server/sessions";
import { superLoginSchema } from "@/lib/validation";

let failures = { count: 0, until: 0 };

export const POST = handle(async (req: NextRequest) => {
  const mode = superAdminMode();
  if (mode === "open") return json({ ok: true, mode });
  if (mode === "misconfigured") throw new HttpError("Set SUPER_ADMIN_PASSWORD and SESSION_SECRET first", 503);
  if (failures.count >= 5 && failures.until > Date.now()) throw new HttpError("Too many attempts. Try again in a minute.", 429);
  const { password } = await readJson(req, superLoginSchema);
  const a = Buffer.from(password);
  const b = Buffer.from(process.env.SUPER_ADMIN_PASSWORD!);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    failures = { count: failures.until > Date.now() ? failures.count + 1 : 1, until: Date.now() + 60_000 };
    throw new HttpError("Wrong password", 401);
  }
  failures = { count: 0, until: 0 };
  const res = json({ ok: true });
  res.cookies.set(SUPER_COOKIE, await signSession("super", 60 * 60 * 12), cookieOptions(60 * 60 * 12));
  return res;
});

export const DELETE = handle(async () => {
  const res = json({ ok: true });
  res.cookies.delete(SUPER_COOKIE);
  return res;
});
