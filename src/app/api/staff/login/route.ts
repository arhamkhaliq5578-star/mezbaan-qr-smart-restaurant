import type { NextRequest } from "next/server";
import { handle, HttpError, json, readJson } from "@/lib/server/http";
import { pinMatches, STAFF_COOKIE, staffAuthMode, staffCookieValue } from "@/lib/server/staff-auth";
import { staffLoginSchema } from "@/lib/validation";

const attempts = new Map<string, { count: number; until: number }>();

export const POST = handle(async (req: NextRequest) => {
  if (staffAuthMode() !== "pin") return json({ ok: true, mode: staffAuthMode() });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const a = attempts.get(ip);
  if (a && a.count >= 5 && a.until > Date.now()) throw new HttpError("Too many attempts. Try again in a minute.", 429);

  const { pin } = await readJson(req, staffLoginSchema);
  if (!pinMatches(pin)) {
    attempts.set(ip, { count: a && a.until > Date.now() ? a.count + 1 : 1, until: Date.now() + 60_000 });
    throw new HttpError("Wrong PIN", 401);
  }
  attempts.delete(ip);
  const res = json({ ok: true });
  res.cookies.set(STAFF_COOKIE, await staffCookieValue(), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 14,
  });
  return res;
});

export const DELETE = handle(async () => {
  const res = json({ ok: true });
  res.cookies.delete(STAFF_COOKIE);
  return res;
});
