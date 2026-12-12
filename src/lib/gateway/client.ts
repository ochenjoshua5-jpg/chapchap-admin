import "server-only";

import { Client, type QueryResultRow } from "pg";

import type { Permission } from "@/lib/auth/policy";
import type { StaffIdentity } from "@/lib/auth/policy";
import { serverEnv } from "@/lib/env";

/**
 * The only path from the web app into privileged SQL.
 *
 * Contract (see APPLY.md):
 *  - one short-lived connection per call, from a dedicated NOINHERIT login whose
 *    only privilege is SET ROLE chapchap_gateway;
 *  - the role and the *verified* JWT claims are set transaction-locally, so a
 *    pooled connection can never leak identity into another request;
 *  - we COMMIT before returning any data. Callers must not stream a response
 *    from inside the transaction (the audit row and the read are atomic).
 *  - no dynamic SQL, no service-role key, no chat tables: only the 8 + 1 RPCs.
 */

const ADMIN_FUNCTIONS = [
  "chapchap_admin_access",
  "chapchap_admin_profile",
  "chapchap_admin_post",
  "chapchap_admin_case",
  "chapchap_admin_announcement",
  "chapchap_admin_maintenance",
  "chapchap_admin_school_code",
  "chapchap_admin_dm",
] as const;

const READ_FUNCTIONS = ["chapchap_admin_whoami"] as const;

export type AdminFunction = (typeof ADMIN_FUNCTIONS)[number];
export type GatewayFunction = AdminFunction | (typeof READ_FUNCTIONS)[number];

export class GatewayError extends Error {
  constructor(
    readonly code: "forbidden" | "invalid" | "unavailable",
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

/** Claims are the verified ones from `getClaims()`, never request JSON. */
export type GatewayClaims = {
  sub: string;
  aal: string;
  amr: unknown;
  is_anonymous: boolean;
  role?: string;
  session_id?: string;
  exp?: number;
};

function mapPgError(error: unknown): GatewayError {
  const e = error as { code?: string; message?: string };
  // 42501 insufficient_privilege: staff/MFA/scope denial raised by Postgres.
  if (e.code === "42501") return new GatewayError("forbidden", "Not permitted", e.message);
  // 22xxx/23514/23503/23505: bad input, constraint or FK from the RPC.
  if (e.code?.startsWith("22") || ["23514", "23503", "23505", "P0001"].includes(e.code ?? "")) {
    return new GatewayError("invalid", "The request could not be completed", e.message);
  }
  return new GatewayError("unavailable", "The command centre database is unavailable", e.code);
}

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const { gatewayUrl } = serverEnv();
  const client = new Client({
    connectionString: gatewayUrl,
    application_name: "chapchap-command-centre",
    statement_timeout: 15_000,
    query_timeout: 20_000,
    ssl: gatewayUrl.includes("sslmode=disable") ? false : undefined,
  });
  try {
    await client.connect();
    return await fn(client);
  } catch (error) {
    throw error instanceof GatewayError ? error : mapPgError(error);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function beginAsStaff(client: Client, claims: GatewayClaims) {
  // Defensive: never run as the gateway role without a user identity.
  if (!claims.sub) throw new GatewayError("forbidden", "Missing identity");
  await client.query("begin");
  await client.query("set local role chapchap_gateway");
  // Transaction-local: `true` for is_local. Parameterised, never interpolated.
  await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
}

/** Run a read-only gateway RPC inside a committed transaction. */
export async function callGateway<T extends QueryResultRow>(
  claims: GatewayClaims,
  fn: GatewayFunction,
  params: unknown[] = [],
): Promise<T[]> {
  if (![...ADMIN_FUNCTIONS, ...READ_FUNCTIONS].includes(fn)) {
    throw new GatewayError("forbidden", "Unknown gateway function");
  }
  const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
  const sql = `select * from public.${fn}(${placeholders})`;
  return withClient(async (client) => {
    try {
      await beginAsStaff(client, claims);
      const result = await client.query<T>(sql, params);
      await client.query("commit");
      return result.rows;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    }
  });
}

export async function fetchStaffIdentity(claims: GatewayClaims): Promise<StaffIdentity | null> {
  const rows = await callGateway<{ chapchap_admin_whoami: unknown }>(claims, "chapchap_admin_whoami");
  const value = rows[0]?.chapchap_admin_whoami;
  if (!value || typeof value !== "object") return null;
  const { role, schools } = value as { role?: unknown; schools?: unknown };
  if (role !== "super_admin" && role !== "admin" && role !== "moderator") return null;
  return {
    userId: claims.sub,
    role,
    schools: Array.isArray(schools) ? schools.filter((s): s is string => typeof s === "string") : [],
  };
}

/** Re-exported for the action wrapper without importing policy internals. */
export type { Permission };
