import "server-only";

import { redirect } from "next/navigation";

import { gatewayClaims } from "@/lib/auth/claims";
import type { StaffSession } from "@/lib/auth/session-types";
import { getSessionState } from "@/lib/auth/session";
import type { GatewayClaims } from "@/lib/gateway/client";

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

/** Verified claims for the current request, ready for the gateway. */
export function claimsForGateway(session: StaffSession): GatewayClaims {
  return gatewayClaims(session.claims);
}
