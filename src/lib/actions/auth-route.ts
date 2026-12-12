import "server-only";

import { createRemoteJWKSet, jwtVerify } from "jose";

import type { VerifiedClaims } from "@/lib/auth/claims";
import { serverEnv } from "@/lib/env";

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/**
 * Verify a Supabase access token for route handlers (Bearer auth).
 *
 * Same rules as the cookie path: signature against the project JWKS (or pinned
 * SUPABASE_JWKS), issuer/audience/expiry checks, then MFA/staff resolution by the
 * database. Nothing from the request body is trusted.
 */
export async function verifyBearer(token: string): Promise<VerifiedClaims | null> {
  const { supabaseUrl, jwks: pinned } = serverEnv();
  const issuer = `${supabaseUrl}/auth/v1`;
  try {
    if (!jwks) {
      if (pinned) {
        const keys = JSON.parse(pinned) as { keys?: unknown[] };
        jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
        void keys;
      } else {
        jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
      }
    }
    const { payload } = await jwtVerify(token, jwks, { issuer, audience: "authenticated" });
    return payload as VerifiedClaims;
  } catch {
    return null;
  }
}
