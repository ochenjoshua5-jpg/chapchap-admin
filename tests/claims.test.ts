import { describe, expect, it } from "vitest";

import { gatewayClaims, mfaStatus, type VerifiedClaims } from "@/lib/auth/claims";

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

  it("requires a TOTP factor specifically", () => {
    expect(mfaStatus({ ...base, amr: [{ method: "phone" }] }, now)).toBe("missing_mfa");
    expect(mfaStatus({ ...base, amr: [] }, now)).toBe("missing_mfa");
  });

  it("rejects anonymous and expired sessions", () => {
    expect(mfaStatus({ ...base, is_anonymous: true }, now)).toBe("anonymous");
    expect(mfaStatus({ ...base, role: "anon" }, now)).toBe("anonymous");
    expect(mfaStatus({ ...base, exp: now - 1 }, now)).toBe("invalid_claims");
    expect(mfaStatus({ ...base, sub: undefined }, now)).toBe("invalid_claims");
    expect(mfaStatus(null, now)).toBe("invalid_claims");
  });

  it("downgrades a malformed amr claim to missing, never verified", () => {
    expect(mfaStatus({ ...base, amr: "totp" }, now)).toBe("missing_mfa");
    expect(mfaStatus({ ...base, amr: [null, { method: "totp" }] }, now)).toBe("verified");
  });
});

describe("gatewayClaims", () => {
  it("forwards only the verified fields and forces the authenticated role", () => {
    const claims = gatewayClaims({ ...base, role: "anon", session_id: "s" });
    expect(claims).toMatchObject({ sub: base.sub, aal: "aal2", role: "authenticated", session_id: "s", is_anonymous: false });
    expect(claims.amr).toEqual([{ method: "totp" }]);
  });

  it("refuses to build claims without a subject", () => {
    expect(() => gatewayClaims({ aal: "aal2" })).toThrow();
  });
});
