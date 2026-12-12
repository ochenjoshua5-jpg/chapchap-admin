/**
 * Pure authorization policy, shared by the server and unit tests.
 * The database (018/019) is the source of truth; this module only decides what
 * the UI may *offer*. Every action is still authorized again inside Postgres.
 */

export type StaffRole = "super_admin" | "admin" | "moderator";

export type StaffIdentity = {
  userId: string;
  role: StaffRole;
  schools: string[];
};

export type Permission =
  | "dashboard.view"
  | "users.read"
  | "users.warn"
  | "users.suspend"
  | "users.ban"
  | "users.delete"
  | "users.restore"
  | "users.override"
  | "posts.read"
  | "posts.moderate"
  | "posts.delete"
  | "posts.feature"
  | "reports.read"
  | "reports.decide"
  | "appeals.decide"
  | "announcements.publish"
  | "maintenance.manage"
  | "schools.codes"
  | "schools.manage"
  | "settings.read"
  | "analytics.view"
  | "audit.read"
  | "dm.read"
  | "staff.manage";

const GLOBAL_READ: Permission[] = [
  "dashboard.view",
  "users.read",
  "posts.read",
  "reports.read",
  "settings.read",
  "analytics.view",
];

const MODERATOR: Permission[] = [
  ...GLOBAL_READ,
  "users.warn",
  "users.suspend",
  "posts.moderate",
  "reports.decide",
  "appeals.decide",
];

const ADMIN: Permission[] = [
  ...GLOBAL_READ,
  "users.warn",
  "users.suspend",
  "users.ban",
  "users.delete",
  "users.restore",
  "users.override",
  "posts.moderate",
  "posts.delete",
  "posts.feature",
  "reports.decide",
  "appeals.decide",
  "announcements.publish",
  "schools.codes",
  // The activity log spans every school, and Postgres only lets global staff read
  // it (cc_private.global_staff). The policy mirrors that: an admin or above.
  "audit.read",
  "dm.read",
];

const SUPER_ADMIN: Permission[] = [
  ...ADMIN,
  // Provisioning and archiving a school is a super-admin act in the database
  // (chapchap_admin_school_upsert/school_archive), unlike rotating a join code.
  "schools.manage",
  "maintenance.manage",
  "staff.manage",
];

const ROLE_PERMISSIONS: Record<StaffRole, ReadonlySet<Permission>> = {
  moderator: new Set(MODERATOR),
  admin: new Set(ADMIN),
  super_admin: new Set(SUPER_ADMIN),
};

export const ROLE_LABELS: Record<StaffRole, string> = {
  super_admin: "Super admin",
  admin: "Admin",
  moderator: "Moderator",
};

const rank: Record<StaffRole, number> = { moderator: 1, admin: 2, super_admin: 3 };

export function isStaffRole(value: unknown): value is StaffRole {
  return value === "super_admin" || value === "admin" || value === "moderator";
}

/** Parse the jsonb returned by `chapchap_admin_whoami()` without trusting its shape. */
export function parseIdentity(value: unknown): StaffIdentity | null {
  if (typeof value !== "object" || value === null) return null;
  const { role, schools } = value as { role?: unknown; schools?: unknown };
  if (!isStaffRole(role)) return null;
  const list = Array.isArray(schools) ? schools.filter((s): s is string => typeof s === "string") : [];
  return { userId: "", role, schools: list };
}

export function can(role: StaffRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/** A moderator only has authority inside the school they are assigned to. */
export function inScope(identity: Pick<StaffIdentity, "role" | "schools">, schoolId: string | null | undefined): boolean {
  if (identity.role !== "moderator") return true;
  if (!schoolId) return false;
  return identity.schools.includes(schoolId);
}

export function outranks(actor: StaffRole, target: StaffRole): boolean {
  return rank[actor] > rank[target];
}
