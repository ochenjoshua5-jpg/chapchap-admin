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

/** Allow-list of RPCs the web app may call. Order/grouping mirrors the migrations. */
export const GATEWAY_FUNCTIONS = [
  // 018: audited commands
  "chapchap_admin_access",
  "chapchap_admin_profile",
  "chapchap_admin_post",
  "chapchap_admin_case",
  "chapchap_admin_announcement",
  "chapchap_admin_maintenance",
  "chapchap_admin_school_code",
  "chapchap_admin_dm",
  // 019: identity
  "chapchap_admin_whoami",
  // 020: module reads and commands
  "chapchap_admin_users",
  "chapchap_admin_user",
  "chapchap_admin_profile_edit",
  "chapchap_admin_posts",
  "chapchap_admin_post_detail",
  "chapchap_admin_blobs",
  "chapchap_admin_media",
  "chapchap_admin_reports",
  "chapchap_admin_report",
  "chapchap_admin_report_assign",
  "chapchap_admin_conversations",
  "chapchap_admin_conversation",
  "chapchap_admin_conversation_participants",
  "chapchap_admin_message",
  "chapchap_admin_dm_export",
  "chapchap_admin_oversight_audit",
  // 021: recorded enforcement check
  "chapchap_admin_audit_probe",
  // 022: platform surfaces
  "chapchap_admin_schools_list",
  "chapchap_admin_school_upsert",
  "chapchap_admin_school_archive",
  "chapchap_admin_announcements",
  "chapchap_admin_guidelines",
  "chapchap_admin_guideline_publish",
  "chapchap_admin_settings",
  "chapchap_admin_settings_update",
  "chapchap_admin_staff_list",
  "chapchap_admin_staff_set",
  "chapchap_admin_audit",
  "chapchap_admin_audit_facets",
  "chapchap_admin_audit_export",
  "chapchap_admin_analytics",
] as const;

export type GatewayFunction = (typeof GATEWAY_FUNCTIONS)[number];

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
  // P0002 = no_data_found: the target row does not exist (or is invisible), which is
  // a bad request from the caller's point of view, not an outage.
  if (e.code?.startsWith("22") || ["23514", "23503", "23505", "P0001", "P0002"].includes(e.code ?? "")) {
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

/**
 * Run a gateway RPC inside one committed transaction. Arguments are passed by
 * *name* with bound parameters, so a caller cannot smuggle SQL through an
 * argument key or value.
 */
export async function callGateway<T extends QueryResultRow>(
  claims: GatewayClaims,
  fn: GatewayFunction,
  args: Record<string, unknown> = {},
): Promise<T[]> {
  if (!GATEWAY_FUNCTIONS.includes(fn)) {
    throw new GatewayError("forbidden", "Unknown gateway function");
  }
  const keys = Object.keys(args);
  for (const key of keys) {
    if (!/^[a-z_][a-z0-9_]*$/.test(key)) throw new GatewayError("forbidden", "Invalid argument name");
  }
  const params = keys.map((key) => args[key]);
  const named = keys.map((key, i) => `${key} => $${i + 1}`).join(", ");
  const sql = `select * from public.${fn}(${named})`;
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
