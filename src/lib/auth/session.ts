import "server-only";

import { cookies } from "next/headers";

import { createClient } from "@/lib/supabase/server";
import { fetchStaffIdentity, GatewayError } from "@/lib/gateway/client";
import { gatewayClaims, mfaStatus, type MfaStatus, type VerifiedClaims } from "@/lib/auth/claims";
import { fixturesEnabled, fixtureClaims, fixtureIdentity, isFixtureName, type FixtureName } from "@/lib/dev/fixtures";
import type { StaffIdentity } from "@/lib/auth/policy";

export type SessionState =
  | { status: "unauthenticated" }
  | { status: "anonymous" }
  | { status: "missing_mfa"; email: string | null }
  | { status: "not_staff"; email: string | null }
  | { status: "ok"; identity: StaffIdentity; email: string | null; claims: VerifiedClaims }
  | { status: "unavailable" };

export type VerifiedSession = {
  claims: VerifiedClaims;
  mfa: MfaStatus;
  email: string | null;
  /** Present only when the database confirms an active staff identity. */
  identity: StaffIdentity | null;
  /** Why the database refused the identity lookup, if it did. */
  lookup: "ok" | "not_staff" | "unavailable";
  /** True when this request was served from a local fixture (never in production). */
  fixture?: boolean;
};

/**
 * Verify the Supabase session and resolve staff scope.
 *
 * `getClaims()` verifies the JWT signature against the project JWKS (or delegates
 * to an Auth-server `getUser()` for symmetric keys); cookie contents are never
 * trusted. Staff scope is then confirmed by `chapchap_admin_whoami`, which
 * re-checks active staff status, TOTP AAL2 and school assignments in Postgres.
 */
export async function readSession(): Promise<VerifiedSession> {
  const cookieStore = await cookies();

  // Local evidence runs only. Requires the server flag, a non-production build,
  // *and* a request that has no Supabase auth cookie at all.
  if (fixturesEnabled() && !cookieStore.getAll().some((c) => c.name.startsWith("sb-"))) {
    const name = cookieStore.get("cc-fixture")?.value;
    if (isFixtureName(name)) {
      const claims = fixtureClaims(name);
      return { claims, mfa: mfaStatus(claims), email: `${name}@fixture.invalid`, identity: fixtureIdentity(name as FixtureName), lookup: "ok", fixture: true };
    }
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) {
    return { claims: {}, mfa: "invalid_claims", email: null, identity: null, lookup: "unavailable" };
  }
  const claims = data.claims as VerifiedClaims;
  const email = typeof (claims as { email?: unknown }).email === "string" ? (claims as { email: string }).email : null;
  const mfa = mfaStatus(claims);
  if (mfa !== "verified") return { claims, mfa, email, identity: null, lookup: "ok" };

  try {
    const identity = await fetchStaffIdentity(gatewayClaims(claims));
    return { claims, mfa, email, identity, lookup: identity ? "ok" : "not_staff" };
  } catch (error) {
    if (error instanceof GatewayError && error.code === "forbidden") {
      return { claims, mfa, email, identity: null, lookup: "not_staff" };
    }
    console.error("[auth] identity lookup failed", { code: error instanceof GatewayError ? error.code : "unknown" });
    return { claims, mfa, email, identity: null, lookup: "unavailable" };
  }
}

/** Collapse a verified session into the state the UI switches on. */
export function sessionState(session: VerifiedSession): SessionState {
  if (session.mfa === "invalid_claims") return { status: "unauthenticated" };
  if (session.mfa === "anonymous") return { status: "anonymous" };
  if (session.mfa === "missing_mfa") return { status: "missing_mfa", email: session.email };
  if (session.lookup === "unavailable") return { status: "unavailable" };
  if (!session.identity) return { status: "not_staff", email: session.email };
  return { status: "ok", identity: session.identity, email: session.email, claims: session.claims };
}

export async function getSessionState(): Promise<SessionState> {
  return sessionState(await readSession());
}

export function isConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.CHAPCHAP_GATEWAY_DATABASE_URL,
  );
}
