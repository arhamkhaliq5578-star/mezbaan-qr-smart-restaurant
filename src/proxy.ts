import { NextResponse, type NextRequest } from "next/server";
import { STAFF_COOKIE, verifyStaffCookie } from "@/lib/server/staff-auth";

/** Staff screens need the staff PIN. API routes check it again themselves. */
export async function proxy(req: NextRequest) {
  if (await verifyStaffCookie(req.cookies.get(STAFF_COOKIE)?.value)) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/staff/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/floor/:path*", "/kitchen/:path*"] };
