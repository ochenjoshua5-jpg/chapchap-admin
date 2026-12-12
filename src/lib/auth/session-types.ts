import type { StaffIdentity } from "@/lib/auth/policy";
import type { VerifiedClaims } from "@/lib/auth/claims";

/** The only session shape that may render staff pages or call the gateway. */
export type StaffSession = { status: "ok"; identity: StaffIdentity; email: string | null; claims: VerifiedClaims };
