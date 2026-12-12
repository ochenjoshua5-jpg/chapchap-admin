import "server-only";

import { notFound } from "next/navigation";

import { claimsForGateway, requireStaffPage } from "@/lib/auth/staff";
import { can, type Permission } from "@/lib/auth/policy";
import type { StaffSession } from "@/lib/auth/session-types";
import type { GatewayClaims } from "@/lib/gateway/client";

export type PageContext = { session: StaffSession; claims: GatewayClaims };

/** Staff gate + verified claims in one call, for pages that talk to the gateway. */
export async function pageContext(): Promise<PageContext> {
  const session = await requireStaffPage();
  return { session, claims: claimsForGateway(session) };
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
