import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { DomainError, getRepo } from "@/lib/data";
import { firstIssue } from "@/lib/validation";
import { STAFF_COOKIE, staffAuthMode, verifyStaffCookie } from "./staff-auth";

export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });

export const jsonError = (message: string, status: number) => json({ error: message }, status);

/** Wraps a route handler: validation, domain and unexpected errors become JSON responses. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return jsonError(e.message, e.status);
      // Name check, not instanceof: the shared repo may come from another server chunk's copy of the class.
      if (e instanceof DomainError || (e instanceof Error && e.name === "DomainError")) {
        return jsonError(e.message, (e as DomainError).status);
      }
      if (e instanceof z.ZodError) return jsonError(firstIssue(e), 400);
      console.error(e);
      return jsonError("Something went wrong. Please try again.", 500);
    }
  };
}

export class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function readJson<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError("Request body must be JSON", 400);
  }
  return schema.parse(body);
}

/** Resolves the guest's table from the URL number + the QR secret sent in the x-table-token header. */
export async function guestTable(req: NextRequest, numberParam: string) {
  const number = Number(numberParam);
  const token = req.headers.get("x-table-token") ?? "";
  if (!Number.isInteger(number) || number < 1 || !token) throw new HttpError("Scan the QR code on your table", 403);
  const table = await getRepo().findTable(number, token);
  if (!table) throw new HttpError("This QR code isn't valid. Please scan the code on your table again.", 403);
  return table;
}

export async function requireStaff(req: NextRequest) {
  if (staffAuthMode() === "misconfigured") {
    throw new HttpError("Staff access is not configured: set STAFF_PIN and STAFF_SESSION_SECRET", 503);
  }
  if (!(await verifyStaffCookie(req.cookies.get(STAFF_COOKIE)?.value))) {
    throw new HttpError("Staff login required", 401);
  }
}
