import "server-only";

import { notFound } from "next/navigation";

import { requireStaffPage } from "@/lib/auth/staff";
import { can, type Permission } from "@/lib/auth/policy";
import type { StaffSession } from "@/lib/auth/session-types";

/**
 * A page's context is just the verified session. Console RPCs are called with the
 * request's own cookie-backed Supabase client, so there is no credential to carry
 * around: `auth.uid()` inside Postgres *is* this session.
 */
export type PageContext = { session: StaffSession };

export async function pageContext(): Promise<PageContext> {
  return { session: await requireStaffPage() };
}

/**
 * Same as `pageContext`, but a module the role cannot read is a 404 rather than a
 * page that renders a "not permitted" panel. The sidebar already hides these; this
 * is the server-side half, so typing the URL changes nothing. Postgres still
 * authorizes every read inside the RPC — this check only mirrors the policy.
 */
export async function permissionPage(permission: Permission): Promise<PageContext> {
  const context = await pageContext();
  if (!can(context.session.identity.role, permission)) notFound();
  return context;
}
