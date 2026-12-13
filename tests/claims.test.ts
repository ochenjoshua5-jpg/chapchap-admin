import { describe, expect, it } from "vitest";

import { mfaStatus, type VerifiedClaims } from "@/lib/auth/claims";

const now = 1_800_000_000;
const base: VerifiedClaims = { sub: "11111111-1111-4111-8111-111111111111", aal: "aal2", amr: [{ method: "totp" }], exp: now + 600 };

describe("mfaStatus", () => {
  it("accepts a verified TOTP AAL2 session", () => {
    expect(mfaStatus(base, now)).toBe("verified");
  });

  it("blocks staff without a second factor", () => {
    expect(mfaStatus({ ...base, aal: "aal1", amr: [{ method: "password" }] }, now)).toBe("missing_mfa");
    // A claimed TOTP factor never substitutes for the aal claim.
    expect(mfaStatus({ ...base, aal: "aal1", amr: [{ method: "totp" }] }, now)).toBe("missing_mfa");
    // Password + TOTP at aal2 is the normal elevated session.
    expect(mfaStatus({ ...base, amr: [{ method: "password" }, { method: "totp" }] }, now)).toBe("verified");
  });

  it("mirrors the database rule: aal2 is the gate, not the factor method", () => {
    // cc_private.is_staff() checks `auth.jwt()->>'aal'` only, so a phone-based
    // second factor is as valid as TOTP; anything below aal2 is refused.
    expect(mfaStatus({ ...base, amr: [{ method: "phone" }] }, now)).toBe("verified");
    expect(mfaStatus({ ...base, aal: "aal1", amr: [] }, now)).toBe("missing_mfa");
  });

  it("rejects anonymous and expired sessions", () => {
    expect(mfaStatus({ ...base, is_anonymous: true }, now)).toBe("anonymous");
    expect(mfaStatus({ ...base, role: "anon" }, now)).toBe("anonymous");
    expect(mfaStatus({ ...base, exp: now - 1 }, now)).toBe("invalid_claims");
    expect(mfaStatus({ ...base, sub: undefined }, now)).toBe("invalid_claims");
    expect(mfaStatus(null, now)).toBe("invalid_claims");
  });

  it("ignores a malformed amr claim instead of trusting it", () => {
    // amr no longer participates in the decision; it cannot grant or deny.
    expect(mfaStatus({ ...base, amr: "totp" }, now)).toBe("verified");
    expect(mfaStatus({ ...base, amr: null, aal: "aal1" }, now)).toBe("missing_mfa");
  });
});
