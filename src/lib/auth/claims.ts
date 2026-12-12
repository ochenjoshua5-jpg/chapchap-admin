/**
 * Pure helpers that turn verified Auth claims into the facts the server relies on.
 * Kept dependency-free so they can be unit tested and grepped for security rules.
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
 * Staff must be a real, non-anonymous user with a TOTP-based AAL2 session.
 * Mirrors `cc_private.staff_role()` in migration 018 — the database remains the
 * final gate, this only avoids rendering an unusable shell.
 */
export function mfaStatus(claims: VerifiedClaims | null | undefined, nowSeconds = Math.floor(Date.now() / 1000)): MfaStatus {
  if (!claims || typeof claims !== "object") return "invalid_claims";
  if (typeof claims.sub !== "string" || !claims.sub) return "invalid_claims";
  if (claims.exp !== undefined && (typeof claims.exp !== "number" || claims.exp <= nowSeconds)) return "invalid_claims";
  if (claims.is_anonymous === true || claims.role === "anon") return "anonymous";
  if (claims.aal !== "aal2") return "missing_mfa";
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  const hasTotp = amr.some((m) => typeof m === "object" && m !== null && (m as { method?: unknown }).method === "totp");
  if (!hasTotp) return "missing_mfa";
  return "verified";
}

/** Claims forwarded to Postgres as transaction-local `request.jwt.claims`. */
export function gatewayClaims(claims: VerifiedClaims): {
  sub: string;
  aal: string;
  amr: unknown;
  is_anonymous: boolean;
  role: "authenticated";
  session_id?: string;
  exp?: number;
} {
  if (!claims.sub) throw new Error("verified claims missing subject");
  return {
    sub: claims.sub,
    aal: claims.aal ?? "",
    amr: claims.amr,
    // Only an explicit true is anonymous; anything else already passed mfaStatus().
    is_anonymous: claims.is_anonymous === true,
    role: "authenticated",
    session_id: claims.session_id,
    exp: claims.exp,
  };
}
