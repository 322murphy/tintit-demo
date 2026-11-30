import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge middleware: cheap gate only (cookie presence) plus a request id and the
 * pathname for server components. Real authorization happens server-side in
 * requireStaff / requireCustomer / requirePartner and in every service call.
 */
const SESSION_COOKIE = "tintit_session";

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);

  const guards: [string, string][] = [
    ["/admin", "/login"],
    ["/installer", "/login"],
  ];
  for (const [prefix, login] of guards) {
    if ((pathname === prefix || pathname.startsWith(`${prefix}/`)) && !hasSession) {
      const url = req.nextUrl.clone();
      url.pathname = login;
      url.search = `?next=${encodeURIComponent(pathname + search)}`;
      return NextResponse.redirect(url);
    }
  }

  const headers = new Headers(req.headers);
  headers.set("x-pathname", pathname + search);
  headers.set("x-request-id", req.headers.get("x-request-id") ?? crypto.randomUUID());
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("x-request-id", headers.get("x-request-id")!);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|media/|brand/|favicon.ico|icon.png|apple-icon.png|robots.txt|sitemap.xml|manifest.webmanifest).*)"],
};
