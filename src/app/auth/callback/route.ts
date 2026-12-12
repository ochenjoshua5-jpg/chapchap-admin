import { NextResponse, type NextRequest } from "next/server";

import { createClient } from "@/lib/supabase/server";

/**
 * PKCE code exchange for email links (invite, recovery, email change).
 * The redirect target is allow-listed to a relative admin path to avoid an
 * open redirect; unauthenticated users still have to pass MFA afterwards.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next") ?? "/admin";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/admin";

  if (!code) return NextResponse.redirect(new URL("/login?error=missing_code", url.origin));

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.warn("[auth] code exchange failed", { code: error.code ?? "unknown" });
    return NextResponse.redirect(new URL("/login?error=exchange_failed", url.origin));
  }
  return NextResponse.redirect(new URL(`/mfa?next=${encodeURIComponent(next)}`, url.origin));
}
