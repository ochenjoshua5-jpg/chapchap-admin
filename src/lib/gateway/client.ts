import "server-only";

import type { Permission } from "@/lib/auth/policy";
import type { StaffIdentity } from "@/lib/auth/policy";
import { serverEnv } from "@/lib/env";

/**
 * The only path from the web app into privileged SQL.
 *
 * Contract (see DEPLOY.md):
 *  - one HTTPS request per call to the Supabase project's PostgREST, carrying the
 *    `chapchap_gateway` role's own JWT in `Authorization`, so the SQL role is
 *    `chapchap_gateway` and no request header can promote an anon request;
 *  - the *user's* verified claims travel as PostgREST's `request.jwt.claim.*`
 *    settings, which apply to that single request transaction only, so no
 *    identity can leak into another request;
 *  - PostgREST answers only after the transaction committed, so a response is
 *    never streamed from inside the transaction (the audit row and the change
 *    are atomic);
 *  - a fixed allow-list of RPC names, arguments by name, no dynamic SQL, no
 *    service-role key, no chat tables.
 *
 * `CHAPCHAP_GATEWAY_KEY` is server-only and is the whole privilege boundary:
 * without it the calls are `authenticated`, and the migrations grant *nothing*
 * to `authenticated` on these functions.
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

function assertArgs(args: Record<string, unknown>) {
  for (const key of Object.keys(args)) {
    if (!/^[a-z_][a-z0-9_]*$/.test(key)) throw new GatewayError("forbidden", "Invalid argument name");
  }
}

/**
 * Run a gateway RPC. Arguments are passed by *name* in the JSON body, so a
 * caller cannot smuggle SQL through an argument key or value; the function name
 * must be on the allow-list above.
 */
export async function callGateway<T = unknown>(
  claims: GatewayClaims,
  fn: GatewayFunction,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (!GATEWAY_FUNCTIONS.includes(fn)) throw new GatewayError("forbidden", "Unknown gateway function");
  if (!claims.sub) throw new GatewayError("forbidden", "Missing identity");
  assertArgs(args);
  const { supabaseUrl, gatewayKey } = serverEnv();

  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: "POST",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        apikey: gatewayKey ?? serverEnv().anonKey,
        authorization: `Bearer ${gatewayKey ?? serverEnv().anonKey}`,
        // PostgREST maps these to transaction-local `request.jwt.claim.*` settings.
        "request.jwt.claim.sub": claims.sub,
        "request.jwt.claim.role": "authenticated",
        "request.jwt.claim.aal": claims.aal,
        "request.jwt.claim.amr": JSON.stringify(claims.amr ?? []),
        "request.jwt.claim.is_anonymous": String(claims.is_anonymous ?? false),
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new GatewayError("unavailable", "The command centre database is unavailable");
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    // 42501 insufficient_privilege: staff/MFA/scope denial raised by Postgres.
    // 401/403: the gateway key is missing or rejected (a deployment fault, but a
    // refusal either way — never retried with a different credential).
    if (response.status === 401 || response.status === 403 || /42501|admin access denied|insufficient_privilege|permission denied/i.test(detail)) {
      throw new GatewayError("forbidden", "Not permitted", detail.slice(0, 200));
    }
    if (response.status >= 500) throw new GatewayError("unavailable", "The command centre database is unavailable", detail.slice(0, 200));
    throw new GatewayError("invalid", "The request could not be completed", detail.slice(0, 200));
  }
  return (await response.json()) as T;
}

/**
 * Read-only calls: server components await the RPC's scalar/JSON result
 * directly, so unwrap the single-column row PostgREST returns.
 */
export async function gatewayQuery<T>(claims: GatewayClaims, fn: GatewayFunction, args: Record<string, unknown> = {}): Promise<T> {
  const rows = await callGateway<Record<string, unknown>[]>(claims, fn, args);
  const row = Array.isArray(rows) ? (rows[0] ?? {}) : (rows as Record<string, unknown>);
  const values = Object.values(row);
  return (values.length === 1 ? values[0] : row) as T;
}

export async function fetchStaffIdentity(claims: GatewayClaims): Promise<StaffIdentity | null> {
  const value = await gatewayQuery<unknown>(claims, "chapchap_admin_whoami");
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
