import { NextResponse, type NextRequest } from "next/server";
import { isSuperAdmin, OWNER_COOKIE, readSession, SUPER_COOKIE } from "@/lib/server/sessions";
import { STAFF_COOKIE, verifyStaffCookie } from "@/lib/server/staff-auth";

/**
 * Page guards. API routes check access again themselves.
 *  /floor, /kitchen  staff PIN, or a logged-in owner
 *  /admin/*          restaurant owner
 *  /super-admin/*    platform owner
 */
export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const owner = await readSession(req.cookies.get(OWNER_COOKIE)?.value);
  let allowed: boolean;
  let login: string;

  if (path.startsWith("/super-admin")) {
    if (path === "/super-admin/login") return NextResponse.next();
    allowed = await isSuperAdmin(req.cookies.get(SUPER_COOKIE)?.value);
    login = "/super-admin/login";
  } else if (path.startsWith("/admin")) {
    if (path === "/admin/login") return NextResponse.next();
    allowed = Boolean(owner);
    login = "/admin/login";
  } else {
    allowed = Boolean(owner) || (await verifyStaffCookie(req.cookies.get(STAFF_COOKIE)?.value));
    login = "/staff/login";
  }
  if (allowed) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = login;
  url.search = `?next=${encodeURIComponent(path)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/floor/:path*", "/kitchen/:path*", "/admin/:path*", "/super-admin/:path*"] };
