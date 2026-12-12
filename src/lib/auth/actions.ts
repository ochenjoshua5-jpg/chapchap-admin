"use server";

import { redirect } from "next/navigation";

import { getSessionState, type SessionState } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/**
 * Authentication actions.
 *
 * Credentials are verified by Supabase Auth directly from the browser (anon key),
 * so a password never passes through our server. These actions only clear or
 * re-check sessions; a forged sign-out is harmless and no platform data changes.
 */

export async function signOutAction() {
  const supabase = await createClient();
  // Revoke this device's session; other devices keep theirs.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login?signed_out=1");
}

export type StaffSession = Extract<SessionState, { status: "ok" }>;

/**
 * Page-level gate. The proxy already requires *a* session; this re-verifies MFA
 * and staff identity on every request (layout + page), never trusting the cookie.
 */
export async function requireStaffPage(): Promise<StaffSession> {
  const state = await getSessionState();
  switch (state.status) {
    case "ok":
      return state;
    case "missing_mfa":
      redirect("/mfa");
    case "unauthenticated":
    case "anonymous":
      redirect("/login");
    case "not_staff":
      redirect("/login?error=not_staff");
    case "unavailable":
      redirect("/login?error=unavailable");
  }
}

