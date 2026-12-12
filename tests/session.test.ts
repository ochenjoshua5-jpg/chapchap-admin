import { describe, expect, it } from "vitest";

import { sessionState, type VerifiedSession } from "@/lib/auth/session";

const identity = { userId: "u1", role: "admin" as const, schools: [] };
const base: VerifiedSession = { claims: {}, mfa: "verified", email: "staff@example.com", identity, lookup: "ok" };

describe("sessionState", () => {
  it("rejects accounts with no staff row (non-admin)", () => {
    expect(sessionState({ ...base, identity: null, lookup: "not_staff" })).toEqual({ status: "not_staff", email: "staff@example.com" });
  });

  it("blocks admins who have not completed MFA", () => {
    expect(sessionState({ ...base, mfa: "missing_mfa", identity: null })).toEqual({ status: "missing_mfa", email: "staff@example.com" });
  });

  it("fails closed when the database cannot confirm identity", () => {
    expect(sessionState({ ...base, identity: null, lookup: "unavailable" }).status).toBe("unavailable");
  });

  it("rejects missing, anonymous and malformed sessions", () => {
    expect(sessionState({ ...base, mfa: "invalid_claims", identity: null }).status).toBe("unauthenticated");
    expect(sessionState({ ...base, mfa: "anonymous", identity: null }).status).toBe("anonymous");
  });

  it("only reports ok with a database-confirmed identity", () => {
    expect(sessionState(base)).toMatchObject({ status: "ok", identity });
  });
});
