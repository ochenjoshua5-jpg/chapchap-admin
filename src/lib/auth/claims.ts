/**
 * Pure helpers that turn verified Auth claims into the facts the server relies on.
 * Kept dependency-free so they can be unit tested and grepped for security rules.
 *
 * There is nothing to forward any more: console RPCs are called with the request's
 * own cookie-backed Supabase session, so Postgres reads `auth.uid()`/`auth.jwt()`
 * from the real session rather than from headers the app asserts.
 */

export type VerifiedClaims = {
  sub?: string;
  aal?: string;
  amr?: unknown;
  is_anonymous?: unknown;
  role?: string;
  exp?: number;
  session_id?: string;
};

export type MfaStatus = "verified" | "missing_mfa" | "anonymous" | "invalid_claims";

/**
 * Staff must be a real, non-anonymous user with an AAL2 session.
 *
 * This mirrors `cc_private.is_staff()` in migration 018 exactly: the rule is one
 * predicate — an active `chapchap_admins` row for `auth.uid()`, `aal = 'aal2'`, and
 * not an anonymous identity. There is deliberately no `amr` requirement: aal2 is
 * only reachable after a verified second factor, whatever method it was.
 *
 * The database is still the final gate; this only avoids rendering a shell that
 * every RPC would refuse.
 */
export function mfaStatus(claims: VerifiedClaims | null | undefined, nowSeconds = Math.floor(Date.now() / 1000)): MfaStatus {
  if (!claims || typeof claims !== "object") return "invalid_claims";
  if (typeof claims.sub !== "string" || !claims.sub) return "invalid_claims";
  if (claims.exp !== undefined && (typeof claims.exp !== "number" || claims.exp <= nowSeconds)) return "invalid_claims";
  if (claims.is_anonymous === true || claims.role === "anon") return "anonymous";
  if (claims.aal !== "aal2") return "missing_mfa";
  return "verified";
}
