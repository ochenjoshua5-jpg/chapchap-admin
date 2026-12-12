import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const getSessionState = vi.fn();
vi.mock("@/lib/auth/session", () => ({ getSessionState: () => getSessionState() }));

const { guardedAction, ActionDenied } = await import("@/lib/actions/guard");

const identity = (role: "super_admin" | "admin" | "moderator", schools: string[] = []) => ({
  userId: "11111111-1111-4111-8111-111111111111",
  role,
  schools,
});

const okSession = (role: "super_admin" | "admin" | "moderator", schools: string[] = []) => ({
  status: "ok" as const,
  identity: identity(role, schools),
  email: "staff@example.com",
  claims: { sub: "123", aal: "aal2", amr: [{ method: "totp" }] },
});

const schema = z.object({ reason: z.string().min(4), school: z.string().optional() });

describe("guardedAction", () => {
  beforeEach(() => getSessionState.mockReset());

  it("rejects an unauthenticated caller before validation", async () => {
    getSessionState.mockResolvedValue({ status: "unauthenticated" });
    const handler = vi.fn();
    const result = await guardedAction({ permission: "users.warn", schema, handler })({ reason: "valid" });
    expect(result).toMatchObject({ ok: false, code: "unauthorized" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("blocks an admin without MFA", async () => {
    getSessionState.mockResolvedValue({ status: "missing_mfa", email: "staff@example.com" });
    const handler = vi.fn();
    const result = await guardedAction({ permission: "users.warn", schema, handler })({ reason: "valid" });
    expect(result).toMatchObject({ ok: false, code: "mfa_required" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects a signed-in non-admin", async () => {
    getSessionState.mockResolvedValue({ status: "not_staff", email: "student@example.com" });
    const result = await guardedAction({ permission: "users.warn", schema, handler: vi.fn() })({ reason: "valid" });
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("denies a moderator a permission reserved for admins", async () => {
    getSessionState.mockResolvedValue(okSession("moderator", ["school-a"]));
    const handler = vi.fn();
    const result = await guardedAction({ permission: "users.ban", schema, handler })({ reason: "valid" });
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns field errors from zod without calling the handler", async () => {
    getSessionState.mockResolvedValue(okSession("admin"));
    const handler = vi.fn();
    const result = await guardedAction({ permission: "users.warn", schema, handler })({ reason: "x" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("validation");
      expect(result.fields?.reason).toBeTruthy();
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes a verified identity and claims to the handler", async () => {
    getSessionState.mockResolvedValue(okSession("admin"));
    const handler = vi.fn().mockResolvedValue({ changed: true });
    const result = await guardedAction({ permission: "users.warn", schema, handler })({ reason: "spam ring" });
    expect(result).toEqual({ ok: true, data: { changed: true } });
    expect(handler).toHaveBeenCalledOnce();
    expect(handler.mock.calls[0]![0].identity.role).toBe("admin");
    expect(handler.mock.calls[0]![1]).toEqual({ reason: "spam ring" });
  });

  it("enforces school scope through ctx.requireSchool", async () => {
    getSessionState.mockResolvedValue(okSession("moderator", ["school-a"]));
    const handler = vi.fn(async (ctx: { requireSchool: (id: string) => void }) => {
      ctx.requireSchool("school-b");
      return true;
    });
    const result = await guardedAction({ permission: "users.warn", schema, handler })({ reason: "valid" });
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("does not leak internal errors to the client", async () => {
    getSessionState.mockResolvedValue(okSession("admin"));
    const handler = vi.fn().mockRejectedValue(new Error("relation secret_table does not exist"));
    const result = await guardedAction({ permission: "users.warn", schema, handler })({ reason: "valid" });
    expect(result).toEqual({ ok: false, code: "internal", error: "Something went wrong." });
  });

  it("maps gateway denials without exposing SQL detail", async () => {
    const { GatewayError } = await import("@/lib/gateway/client");
    getSessionState.mockResolvedValue(okSession("admin"));
    const handler = vi.fn().mockRejectedValue(new GatewayError("forbidden", "x", "row-level detail"));
    const result = await guardedAction({ permission: "users.warn", schema, handler })({ reason: "valid" });
    expect(result).toEqual({ ok: false, code: "forbidden", error: "Not permitted." });
  });

  it("honours explicit role exclusions", async () => {
    getSessionState.mockResolvedValue(okSession("admin"));
    const result = await guardedAction({ permission: "users.ban", schema, handler: vi.fn(), roles: ["super_admin"] })({ reason: "valid" });
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("reports ActionDenied as a conflict when the handler says so", async () => {
    getSessionState.mockResolvedValue(okSession("admin"));
    const handler = vi.fn().mockRejectedValue(new ActionDenied("conflict", "Case already closed"));
    const result = await guardedAction({ permission: "reports.decide", schema, handler })({ reason: "valid" });
    expect(result).toEqual({ ok: false, code: "conflict", error: "Case already closed" });
  });
});
