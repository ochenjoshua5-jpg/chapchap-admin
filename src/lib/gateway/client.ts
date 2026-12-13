import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Permission, StaffIdentity } from "@/lib/auth/policy";
import { createClient } from "@/lib/supabase/server";

/**
 * The only path from the web app into privileged SQL.
 *
 * Contract (see DEPLOY.md §7):
 *  - every console RPC is `security definer`, `set search_path = ''`, and
 *    authorizes the *caller's own* Supabase session in-database:
 *    an active `chapchap_admins` row for `auth.uid()`, `aal = 'aal2'`, and the
 *    per-school scope check. There is no gateway role and no minted token;
 *  - calls are made with the signed-in admin's session (cookie-backed client), so
 *    `auth.uid()` and `auth.jwt()` are the verified operator's, never a forwarded
 *    header that a request could forge;
 *  - PostgREST answers only after the transaction committed, so the audit row and
 *    the change are atomic and never streamed mid-transaction;
 *  - a fixed allow-list of RPC names, arguments by name, no dynamic SQL, and the
 *    `sb_secret`/service-role key is never used here — it exists only for Auth
 *    admin tasks.
 */

/** Allow-list of RPCs the web app may call. Order/grouping mirrors the migrations. */
export const ADMIN_FUNCTIONS = [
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

export type AdminFunction = (typeof ADMIN_FUNCTIONS)[number];

export class AdminRpcError extends Error {
  constructor(
    readonly code: "forbidden" | "invalid" | "unavailable",
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "AdminRpcError";
  }
}

function assertArgs(args: Record<string, unknown>) {
  for (const key of Object.keys(args)) {
    if (!/^[a-z_][a-z0-9_]*$/.test(key)) throw new AdminRpcError("forbidden", "Invalid argument name");
  }
}

function classify(detail: string, status: number | undefined): AdminRpcError {
  if (status === 401 || status === 403 || /42501|admin access denied|insufficient_privilege|permission denied/i.test(detail)) {
    return new AdminRpcError("forbidden", "Not permitted", detail.slice(0, 200));
  }
  if (!status || status >= 500) return new AdminRpcError("unavailable", "The command centre database is unavailable", detail.slice(0, 200));
  return new AdminRpcError("invalid", "The request could not be completed", detail.slice(0, 200));
}

/**
 * Run one console RPC as the current request's signed-in admin.
 *
 * Arguments are passed by *name* in the JSON body, so a caller cannot smuggle SQL
 * through an argument key or value, and the function name must be on the
 * allow-list. The database re-authorizes from the session on every call.
 */
export async function adminRpc<T = unknown>(
  fn: AdminFunction,
  args: Record<string, unknown> = {},
  client?: SupabaseClient,
): Promise<T> {
  if (!ADMIN_FUNCTIONS.includes(fn)) throw new AdminRpcError("forbidden", "Unknown admin function");
  assertArgs(args);

  const supabase = client ?? (await createClient());
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const detail = `${error.code ?? ""} ${error.message ?? ""}`.trim();
    throw classify(detail, error.code === "42501" ? 403 : undefined);
  }
  return data as T;
}

/**
 * Read-only calls: server components await the RPC's scalar/JSON result, so
 * unwrap the single-column row PostgREST returns.
 */
export async function adminQuery<T>(fn: AdminFunction, args: Record<string, unknown> = {}, client?: SupabaseClient): Promise<T> {
  const rows = await adminRpc<Record<string, unknown>[]>(fn, args, client);
  const row = Array.isArray(rows) ? (rows[0] ?? {}) : (rows as Record<string, unknown>);
  const values = Object.values(row);
  return (values.length === 1 ? values[0] : row) as T;
}

export async function fetchStaffIdentity(client?: SupabaseClient): Promise<StaffIdentity | null> {
  const value = await adminQuery<unknown>("chapchap_admin_whoami", {}, client);
  if (!value || typeof value !== "object") return null;
  const { role, schools } = value as { role?: unknown; schools?: unknown };
  if (role !== "super_admin" && role !== "admin" && role !== "moderator") return null;
  const sub = (await (client ?? (await createClient())).auth.getClaims()).data?.claims?.sub;
  if (typeof sub !== "string" || !sub) return null;
  return {
    userId: sub,
    role,
    schools: Array.isArray(schools) ? schools.filter((s): s is string => typeof s === "string") : [],
  };
}

/** Re-exported for the action wrapper without importing policy internals. */
export type { Permission };
