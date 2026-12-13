import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import type { Database } from "@/lib/database.types";

const PUBLIC_PATHS = ["/login", "/auth/callback", "/api/health"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function copyCookies(from: NextResponse, to: NextResponse) {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie);
  return to;
}

/**
 * Refresh the Supabase session and apply the coarse route guard.
 *
 * The proxy only knows whether a *user session* exists. Staff identity, MFA and
 * scope are re-checked in the server layout on every request (`getStaffSession`),
 * because cookie/JWT presence alone must never grant authorization.
 */
export async function refreshSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Local evidence runs: CC_DEV_FIXTURES=1 with no Supabase session cookie at all.
  // Mirrors the guard in session.ts; never enabled in a production build.
  if (process.env.NODE_ENV !== "production" && process.env.CC_DEV_FIXTURES === "1" && !request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) {
    return response;
  }

  if (!url || !anonKey) {
    if (isPublic(request.nextUrl.pathname)) return response;
    return NextResponse.redirect(new URL("/login?error=config", request.url));
  }

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  // getUser() validates the access token with the Auth server, so a forged or
  // revoked session cookie cannot reach protected routes.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  if (!user && !isPublic(pathname)) {
    const target = new URL("/login", request.url);
    if (pathname !== "/") target.searchParams.set("next", pathname + request.nextUrl.search);
    return copyCookies(response, NextResponse.redirect(target));
  }
  if (user && pathname === "/login") {
    return copyCookies(response, NextResponse.redirect(new URL("/admin", request.url)));
  }
  return response;
}
