import { NextResponse, type NextRequest } from "next/server";
import { isValidSession, SESSION_COOKIE } from "@/lib/auth";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/login" || pathname.startsWith("/api/auth/")) return NextResponse.next();
  // View-only links for clients: these routes check the link's own token (and PIN) and cannot write.
  if (pathname.startsWith("/view/") || pathname.startsWith("/api/share/")) return NextResponse.next();

  if (await isValidSession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // "brand/" holds the logo, which also has to load on the sign-in page and on view-only pages.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|workers/|brand/|icon\\.png|icon$).*)"],
};
