import "server-only";

import type { GatewayClaims } from "@/lib/gateway/client";
import { gatewayQuery } from "@/lib/gateway/client";

/**
 * Read models for the platform surfaces (migration 022). Each function is a thin
 * mapping to exactly one gateway RPC, so the database — not the UI — decides the
 * shape, the scope and whether the caller may read at all. Failures are returned
 * as an `error` marker so a page can render a bounded state instead of crashing.
 */

export type Loaded<T> = { data: T; error: null } | { data: null; error: "forbidden" | "unavailable" | "invalid" };

export type Paged<T> = { items: T[]; next: string | null; page_size: number };

async function load<T>(claims: GatewayClaims, fn: Parameters<typeof gatewayQuery>[1], args: Record<string, unknown> = {}, fallback?: T): Promise<Loaded<T>> {
  try {
    return { data: await gatewayQuery<T>(claims, fn, args), error: null };
  } catch (error) {
    const code = (error as { code?: string }).code;
    // A `fallback` is for runs where a refusal is *expected* (a moderator has no
    // network view, so the scale panel is empty rather than an error). It never
    // replaces the error marker on the primary read of a page.
    if (fallback !== undefined) return { data: fallback, error: null };
    return { data: null, error: code === "forbidden" ? "forbidden" : code === "invalid" ? "invalid" : "unavailable" };
  }
}

export type SchoolRow = {
  id: string;
  name: string;
  network_id: string;
  handle_suffix: string;
  created_at: string;
  archived_at: string | null;
  code_configured: boolean;
  code_expires_at: string | null;
  code_expired: boolean;
  students: number;
};

export type AnnouncementRow = {
  id: string;
  school_id: string | null;
  title: string;
  body: string;
  kind: "notice" | "maintenance" | "safety";
  created_at: string;
  deleted_at: string | null;
  school_name: string | null;
  author_role: string | null;
};

export type Guideline = { version: number; body: string; published: boolean; created_at: string; created_by: string };

export type PlatformSettings = {
  maintenance: boolean;
  notice: string | null;
  guidelines_version: number | null;
  admin_count: number;
  school_count: number;
};

export type StaffRow = {
  id: string;
  role: "super_admin" | "admin" | "moderator";
  active: boolean;
  handle: string | null;
  schools: Array<{ id: string; name: string }>;
  self: boolean;
};

export type AuditRow = {
  id: string;
  actor_id: string;
  actor_handle: string | null;
  actor_role: string | null;
  action: string;
  target_id: string;
  reason: string;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  occurred_at: string;
  prev_hash: string | null;
  row_hash: string | null;
};

export type AuditFacets = {
  actions: Array<{ action: string; n: number }>;
  actors: Array<{ id: string; handle: string | null; role: string | null }>;
};

export type Analytics = {
  window_days: number;
  generated_at: string;
  school: string | null;
  totals: {
    registrations: number;
    registrations_in_window: number;
    active_accounts: number;
    posts: number;
    comments: number;
    follows: number;
    reposts: number;
    reviewers: number;
  };
  likes: { total: number; genuine: number };
  daily: Array<{ day: string; registrations: number; dau: number; posts: number; comments: number }>;
  wau: number;
  mau: number;
  schools: Array<{ id: string; name: string; registrations: number; active_accounts: number; posts: number; comments: number }>;
};

type Args = Record<string, string | number | null | undefined>;

/** Drop absent filters so the RPC's own defaults apply (never send "" as a value). */
function clean(args: Args) {
  return Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined && v !== null && v !== ""));
}

export const platform = {
  schools: (claims: GatewayClaims) => load<SchoolRow[]>(claims, "chapchap_admin_schools_list"),
  announcements: (claims: GatewayClaims, a: Args) =>
    load<Paged<AnnouncementRow>>(claims, "chapchap_admin_announcements", clean({ state: a.state, cursor: a.cursor, page_size: Number(a.page_size ?? 25) })),
  guidelines: (claims: GatewayClaims) => load<Guideline[]>(claims, "chapchap_admin_guidelines"),
  settings: (claims: GatewayClaims) => load<PlatformSettings>(claims, "chapchap_admin_settings"),
  /**
   * Settings as a *secondary* panel. A moderator may not read network settings, and
   * that refusal is expected: they see the scale figures instead of an error page.
   */
  settingsOrEmpty: (claims: GatewayClaims) =>
    load<PlatformSettings | null>(claims, "chapchap_admin_settings", {}, null),
  staff: (claims: GatewayClaims) => load<StaffRow[]>(claims, "chapchap_admin_staff_list"),
  audit: (claims: GatewayClaims, a: Args) =>
    load<Paged<AuditRow>>(
      claims,
      "chapchap_admin_audit",
      clean({
        q: a.q,
        action: a.action,
        actor: a.actor,
        target: a.target,
        since: a.since,
        before: a.before,
        cursor: a.cursor,
        page_size: Number(a.page_size ?? 50),
      }),
    ),
  auditFacets: (claims: GatewayClaims) => load<AuditFacets>(claims, "chapchap_admin_audit_facets"),
  analytics: (claims: GatewayClaims, a: Args) =>
    load<Analytics>(claims, "chapchap_admin_analytics", clean({ days: Number(a.days ?? 30), school: a.school })),
};
