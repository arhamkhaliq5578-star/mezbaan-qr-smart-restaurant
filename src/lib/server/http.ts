import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { DomainError, getRepo } from "@/lib/data";
import { firstIssue } from "@/lib/validation";
import { checkGeofence, OUTSIDE_MESSAGE, parseLocationHeader } from "@/lib/domain/geo";
import { geofenceOf, type Feature, type RestaurantSettings } from "@/lib/domain/settings";
import type { DiningTable } from "@/lib/domain/types";
import { isSuperAdmin, OWNER_COOKIE, readSession, SUPER_COOKIE } from "./sessions";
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

/**
 * Staff screens. Returns the restaurant they work on: the owner's restaurant when an owner is
 * logged in (owners can run their own floor and kitchen), otherwise this deployment's default.
 */
export async function requireStaff(req: NextRequest): Promise<string> {
  const ownerRid = await readSession(req.cookies.get(OWNER_COOKIE)?.value);
  if (ownerRid) return ownerRid;
  if (staffAuthMode() === "misconfigured") {
    throw new HttpError("Staff access is not configured: set STAFF_PIN and STAFF_SESSION_SECRET", 503);
  }
  if (!(await verifyStaffCookie(req.cookies.get(STAFF_COOKIE)?.value))) {
    throw new HttpError("Staff login required", 401);
  }
  return getRepo().restaurantId();
}

/** Staff may only act on their own restaurant's tables. */
export async function assertOwnTable(restaurantId: string, tableId: string | null) {
  if (!tableId || (await getRepo().restaurantOfTable(tableId)) !== restaurantId) throw new HttpError("Not found", 404);
}

export async function requireOwner(req: NextRequest): Promise<string> {
  const rid = await readSession(req.cookies.get(OWNER_COOKIE)?.value);
  if (!rid) throw new HttpError("Owner login required", 401);
  const account = await getRepo().getAccount(rid);
  if (!account) throw new HttpError("Owner login required", 401);
  if (account.status === "suspended") throw new HttpError("This restaurant is suspended. Contact Mezbaan support.", 403);
  return rid;
}

export async function requireSuperAdmin(req: NextRequest) {
  if (!(await isSuperAdmin(req.cookies.get(SUPER_COOKIE)?.value))) throw new HttpError("Super admin login required", 401);
}

/** Everything a guest request needs to know about its restaurant. Refuses suspended restaurants. */
export async function guestContext(table: DiningTable) {
  const repo = getRepo();
  const [account, settings] = await Promise.all([repo.getAccount(table.restaurantId), repo.getSettings(table.restaurantId)]);
  if (!account || account.status === "suspended") throw new HttpError("This restaurant isn't taking orders right now.", 403);
  return { account, settings };
}

export function requireFeature(features: Record<Feature, boolean>, feature: Feature, label: string) {
  if (!features[feature]) throw new HttpError(`${label} is turned off at this restaurant.`, 403);
}

/** Re-checks the guest's GPS position on the server (the browser sends x-guest-location). */
export function requireInside(req: NextRequest, settings: RestaurantSettings) {
  const result = checkGeofence(geofenceOf(settings), parseLocationHeader(req.headers.get("x-guest-location")));
  if (!result.allowed) throw new HttpError(OUTSIDE_MESSAGE, 403);
}
