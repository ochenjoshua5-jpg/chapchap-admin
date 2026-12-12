import "server-only";

import { callGateway, GATEWAY_FUNCTIONS, GatewayError, type GatewayClaims, type GatewayFunction } from "@/lib/gateway/client";
import type { QueryResultRow } from "pg";
import { serverEnv } from "@/lib/env";

/**
 * Read-only gateway calls that server components can await directly.
 *
 * Same contract as `callGateway` (role + transaction-local claims + commit before
 * the caller sees rows), but implemented over PostgREST so it works on the
 * deployed stack without a raw database host. The functions are executable only
 * by `chapchap_gateway`; the API role `authenticated` cannot call them, which the
 * database tests assert. The bearer token below is therefore the project's anon
 * JWT: it identifies the role `authenticated`, nothing more. The *user's* verified
 * claims travel in `request.jwt.claims`, which PostgREST sets from
 * `request.jwt.claim.*` headers for this call only.
 */
export async function gatewayQuery<T>(claims: GatewayClaims, fn: GatewayFunction, args: Record<string, unknown> = {}): Promise<T> {
  if (!GATEWAY_FUNCTIONS.includes(fn)) throw new GatewayError("forbidden", "Unknown gateway function");
  if (process.env.CHAPCHAP_GATEWAY_PG === "1") {
    // Local/self-hosted mode: talk to Postgres directly with the same allow-list,
    // role switch, transaction-local claims and commit-before-return contract.
    const rows = await callGateway<QueryResultRow>(claims, fn, args);
    const row = rows[0] ?? {};
    const values = Object.values(row);
    return (values.length === 1 ? values[0] : row) as T;
  }
  const { supabaseUrl, anonKey } = serverEnv();
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: "POST",
    cache: "no-store",
    headers: {
      "content-type": "application/json",
      apikey: anonKey,
      authorization: `Bearer ${anonKey}`,
      accept: "application/json",
      // PostgREST maps these to transaction-local `request.jwt.claim.*` settings.
      "request.jwt.claim.sub": claims.sub,
      "request.jwt.claim.role": "authenticated",
      "request.jwt.claim.aal": claims.aal,
      "request.jwt.claim.amr": JSON.stringify(claims.amr ?? []),
      "request.jwt.claim.is_anonymous": String(claims.is_anonymous ?? false),
    },
    body: JSON.stringify(args),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 401 || response.status === 403 || /42501|admin access denied|insufficient_privilege/i.test(detail)) {
      throw new GatewayError("forbidden", "Not permitted");
    }
    if (response.status >= 500) throw new GatewayError("unavailable", "The command centre database is unavailable");
    throw new GatewayError("invalid", "The request could not be completed");
  }
  return (await response.json()) as T;
}
