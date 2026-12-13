/**
 * Deterministic fixture sessions for local preview and evidence runs.
 *
 * Fixtures are only possible when ALL of the following hold:
 *   - the app is not a production build,
 *   - CC_DEV_FIXTURES=1 was set when the server started,
 *   - the request carried no real Supabase session cookie (checked in session.ts).
 * No tenant input selects a fixture role, and no fixture can reach the database:
 * privileged console calls still require a real verified Supabase session.
 */
import type { VerifiedClaims } from "@/lib/auth/claims";
import type { StaffIdentity, StaffRole } from "@/lib/auth/policy";

export type FixtureName = "admin" | "moderator" | "nonstaff" | "nomfa" | "super_admin";

export function fixturesEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.CC_DEV_FIXTURES === "1";
}

const UUID: Record<FixtureName, string> = {
  super_admin: "10000000-0000-4000-8000-000000000001",
  admin: "10000000-0000-4000-8000-000000000002",
  moderator: "10000000-0000-4000-8000-000000000003",
  nonstaff: "10000000-0000-4000-8000-000000000004",
  nomfa: "10000000-0000-4000-8000-000000000005",
};

export function isFixtureName(value: string | undefined | null): value is FixtureName {
  return typeof value === "string" && value in UUID;
}

export function fixtureClaims(name: FixtureName, nowSeconds = Math.floor(Date.now() / 1000)): VerifiedClaims {
  const shared = { sub: UUID[name], exp: nowSeconds + 900, email: `${name}@fixture.invalid`, session_id: "fixture" };
  if (name === "nomfa") return { ...shared, aal: "aal1", amr: [{ method: "password" }], is_anonymous: false };
  if (name === "nonstaff") return { ...shared, aal: "aal2", amr: [{ method: "totp" }], is_anonymous: false };
  return { ...shared, aal: "aal2", amr: [{ method: "password" }, { method: "totp" }], is_anonymous: false };
}

export function fixtureIdentity(name: FixtureName): StaffIdentity | null {
  if (name === "nonstaff" || name === "nomfa") return null;
  const role: StaffRole = name;
  return {
    userId: UUID[name],
    role,
    schools: name === "moderator" ? ["20000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000002"] : [],
  };
}
