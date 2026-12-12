import { describe, expect, it } from "vitest";

import { can, inScope, outranks, parseIdentity, type StaffRole } from "@/lib/auth/policy";

describe("role permissions", () => {
  it("gives moderators moderation but never global powers", () => {
    const role: StaffRole = "moderator";
    expect(can(role, "users.warn")).toBe(true);
    expect(can(role, "reports.decide")).toBe(true);
    expect(can(role, "users.ban")).toBe(false);
    expect(can(role, "dm.read")).toBe(false);
    expect(can(role, "maintenance.manage")).toBe(false);
    expect(can(role, "staff.manage")).toBe(false);
    expect(can(role, "announcements.publish")).toBe(false);
  });

  it("gives admins global data access including private messages", () => {
    expect(can("admin", "dm.read")).toBe(true);
    expect(can("admin", "users.ban")).toBe(true);
    expect(can("admin", "staff.manage")).toBe(false);
    expect(can("admin", "maintenance.manage")).toBe(false);
  });

  it("reserves staff provisioning and maintenance for super admins", () => {
    expect(can("super_admin", "staff.manage")).toBe(true);
    expect(can("super_admin", "maintenance.manage")).toBe(true);
    expect(can("super_admin", "dm.read")).toBe(true);
  });

  it("orders roles strictly", () => {
    expect(outranks("super_admin", "admin")).toBe(true);
    expect(outranks("admin", "moderator")).toBe(true);
    expect(outranks("moderator", "admin")).toBe(false);
    expect(outranks("admin", "admin")).toBe(false);
  });
});

describe("school scope", () => {
  it("limits moderators to assigned schools", () => {
    const mod = { role: "moderator" as const, schools: ["school-a"] };
    expect(inScope(mod, "school-a")).toBe(true);
    expect(inScope(mod, "school-b")).toBe(false);
    expect(inScope(mod, null)).toBe(false);
  });

  it("does not scope global roles", () => {
    expect(inScope({ role: "admin", schools: [] }, "school-b")).toBe(true);
    expect(inScope({ role: "super_admin", schools: [] }, null)).toBe(true);
  });
});

describe("identity parsing", () => {
  it("rejects unknown roles, null and malformed payloads", () => {
    expect(parseIdentity(null)).toBeNull();
    expect(parseIdentity("admin")).toBeNull();
    expect(parseIdentity({ role: "owner", schools: [] })).toBeNull();
    expect(parseIdentity({ role: "admin", schools: "all" })?.schools).toEqual([]);
  });

  it("keeps only string school ids", () => {
    expect(parseIdentity({ role: "moderator", schools: ["a", 3, null, "b"] })).toMatchObject({ role: "moderator", schools: ["a", "b"] });
  });
});

describe("platform surfaces (022)", () => {
  it("keeps provisioning and maintenance for super admins", () => {
    for (const role of ["admin", "moderator"] as StaffRole[]) {
      expect(can(role, "schools.manage")).toBe(false);
      expect(can(role, "maintenance.manage")).toBe(false);
      expect(can(role, "staff.manage")).toBe(false);
    }
    expect(can("super_admin", "schools.manage")).toBe(true);
  });

  it("lets admins rotate codes, announce and read the log, but moderators only announce never", () => {
    expect(can("admin", "schools.codes")).toBe(true);
    expect(can("admin", "announcements.publish")).toBe(true);
    expect(can("admin", "audit.read")).toBe(true);
    expect(can("moderator", "announcements.publish")).toBe(false);
    expect(can("moderator", "schools.codes")).toBe(false);
    // The activity log spans every school; Postgres only admits global staff.
    expect(can("moderator", "audit.read")).toBe(false);
  });

  it("gives every staff role analytics, scoped rather than denied", () => {
    for (const role of ["moderator", "admin", "super_admin"] as StaffRole[]) {
      expect(can(role, "analytics.view")).toBe(true);
      expect(can(role, "settings.read")).toBe(true);
    }
  });
});
