import "server-only";

import { cookies } from "next/headers";

import type { MfaStatus, VerifiedClaims } from "@/lib/auth/claims";
import { mfaStatus } from "@/lib/auth/claims";
import type { StaffIdentity } from "@/lib/auth/policy";
import { fixturesEnabled, fixtureClaims, fixtureIdentity, isFixtureName } from "@/lib/dev/fixtures";
import { fetchStaffIdentity, AdminRpcError } from "@/lib/gateway/client";
import { createClient } from "@/lib/supabase/server";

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
  identity: StaffIdentity | null;
  lookup: "ok" | "not_staff" | "unavailable";
  fixture?: boolean;
};

export type ClaimSource = () => Promise<VerifiedClaims | null>;

/**
 * Local evidence runs only: needs a non-production build, CC_DEV_FIXTURES=1, a
 * fixture cookie and *no* Supabase session cookie. Never reachable in production
 * and never able to call a console RPC.
 */
async function fixtureSession(): Promise<VerifiedSession | null> {
  if (!fixturesEnabled()) return null;
  const store = await cookies();
  if (store.getAll().some((c) => c.name.startsWith("sb-"))) return null;
  const name = store.get("cc-fixture")?.value;
  if (!isFixtureName(name)) return null;
  const claims = fixtureClaims(name);
  return {
    claims,
    mfa: mfaStatus(claims),
    email: `${name}@fixture.invalid`,
    identity: fixtureIdentity(name),
    lookup: "ok",
    fixture: true,
  };
}

/**
 * Verify a Supabase session and resolve staff scope.
 *
 * Cookie requests (pages, server actions) verify through `getClaims()` (JWKS
 * signature, Auth-server fallback). Bearer requests (route handlers used by the
 * mobile-session checks) pass the token explicitly. Either way the identity is
 * then confirmed by `chapchap_admin_whoami`, which re-checks active staff, TOTP
 * AAL2 and school scope inside Postgres.
 */
export async function readSession(source?: ClaimSource): Promise<VerifiedSession> {
  const fixture = await fixtureSession();
  if (fixture) return fixture;

  const supabase = await createClient();
  let claims: VerifiedClaims | null = null;

  if (source) claims = await source();
  else {
    const { data, error } = await supabase.auth.getClaims();
    if (!error && data?.claims) claims = data.claims as VerifiedClaims;
  }
  if (!claims) return { claims: {}, mfa: "invalid_claims", email: null, identity: null, lookup: "unavailable" };

  const email = typeof (claims as { email?: unknown }).email === "string" ? (claims as { email: string }).email : null;
  const mfa = mfaStatus(claims);
  if (mfa !== "verified") return { claims, mfa, email, identity: null, lookup: "ok" };

  try {
    // The whoami RPC runs with this request's session, so it sees exactly the
    // identity `getClaims()` just verified. No credential is forwarded.
    const identity = await fetchStaffIdentity(supabase);
    return { claims, mfa, email, identity, lookup: identity ? "ok" : "not_staff" };
  } catch (error) {
    if (error instanceof AdminRpcError && error.code === "forbidden") {
      return { claims, mfa, email, identity: null, lookup: "not_staff" };
    }
    console.error("[auth] identity lookup failed", { code: error instanceof AdminRpcError ? error.code : "unknown" });
    return { claims, mfa, email, identity: null, lookup: "unavailable" };
  }
}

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
  // Only the public project URL and publishable key are needed: admins sign in
  // through Supabase Auth and every console RPC authorizes that same session.
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) && Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
