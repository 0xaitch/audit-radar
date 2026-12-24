import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, valid } from "./lib/auth.ts";

/** Every page needs the login cookie; without it you get the login page. */
export async function proxy(request: NextRequest) {
  if (await valid(request.cookies.get(COOKIE)?.value)) return NextResponse.next();
  const url = new URL("/login", request.url);
  if (request.nextUrl.pathname !== "/") url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except the login page, Next's own assets and the icon.
  matcher: ["/((?!login|_next/static|_next/image|icon.svg|favicon.ico).*)"],
};
