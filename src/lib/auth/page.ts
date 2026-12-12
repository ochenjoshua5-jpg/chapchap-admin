import "server-only";

import { claimsForGateway, requireStaffPage } from "@/lib/auth/staff";
import type { StaffSession } from "@/lib/auth/session-types";
import type { GatewayClaims } from "@/lib/gateway/client";

export type PageContext = { session: StaffSession; claims: GatewayClaims };

/** Staff gate + verified claims in one call, for pages that talk to the gateway. */
export async function pageContext(): Promise<PageContext> {
  const session = await requireStaffPage();
  return { session, claims: claimsForGateway(session) };
}
