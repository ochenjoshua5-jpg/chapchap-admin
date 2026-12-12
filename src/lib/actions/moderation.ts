"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionDenied, guardedAction } from "@/lib/actions/guard";
import { can } from "@/lib/auth/policy";
import { gatewayQuery } from "@/lib/gateway/client";

/**
 * Moderation commands. Every action:
 *   1. re-verifies session + TOTP + role permission (guardedAction),
 *   2. validates its payload with zod,
 *   3. calls exactly one audited gateway RPC, which re-authorizes in Postgres.
 * No action touches tables directly, and every one demands a written reason so
 * the audit log is useful months later.
 *
 * `datetime-local` has no timezone, so the client sends its UTC offset and we
 * convert explicitly; the database still rejects a past or infinite expiry.
 */

const reason = z.string().trim().min(4, "Give a reason of at least 4 characters").max(500, "Keep the reason under 500 characters");
const uuid = z.uuid("Pick a valid record");
const offset = z.coerce.number().int().min(-840).max(840).default(0);
const field = (value: unknown) => (typeof value === "string" ? value.trim() : value);
const reasonField = z.preprocess(field, reason);

const profileOps = [
  "warn",
  "clear_warning",
  "suspend",
  "unsuspend",
  "ban",
  "unban",
  "block",
  "unblock",
  "delete",
  "restore",
] as const;
const globalOps = new Set(["ban", "unban", "delete", "restore", "clear_warning", "unsuspend"]);

/**
 * `datetime-local` carries no zone. The dialog sends the browser's UTC offset in
 * minutes (as `Date#getTimezoneOffset`, i.e. positive west of UTC), so the value
 * is interpreted where the moderator sits, not where the server runs.
 */
function localToUtc(value: string | undefined, offsetMinutes: number | undefined): Date | null {
  const parsed = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, "Choose an end date and time").safeParse(value);
  if (!parsed.success) return null;
  const naive = new Date(`${parsed.data}:00Z`);
  if (Number.isNaN(naive.getTime())) return null;
  const at = new Date(naive.getTime() + (offsetMinutes ?? 0) * 60_000);
  return Number.isNaN(at.getTime()) ? null : at;
}

export const profileAction = guardedAction({
  permission: "users.warn",
  schema: z.object({ target: uuid, op: z.enum(profileOps), reason: reasonField, until: z.string().optional(), offset: offset.optional() }),
  handler: async (ctx, input) => {
    const { target, op, reason: why, until, offset: tz } = input as {
      target: string;
      op: (typeof profileOps)[number];
      reason: string;
      until?: string;
      offset?: number;
    };
    if (globalOps.has(op) && ctx.identity.role === "moderator") throw new ActionDenied("forbidden", "Only an admin can do that.");
    // Postgres also treats a suspension longer than 24h as an admin power. Mirror
    // that here so the UI states the rule rather than surfacing a raw denial.
    if (op === "suspend" && ctx.identity.role === "moderator" && until) {
      const requested = localToUtc(until, tz);
      if (requested && requested.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        throw new ActionDenied("forbidden", "Moderators can suspend for up to 24 hours.");
      }
    }

    let untilAt: string | null = null;
    if (op === "suspend") {
      const at = localToUtc(until, tz);
      if (!at) throw new ActionDenied("conflict", "Choose a suspension end date and time.");
      if (at.getTime() <= Date.now()) throw new ActionDenied("conflict", "The suspension must end in the future.");
      if (ctx.identity.role === "moderator" && at.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        throw new ActionDenied("forbidden", "Moderators can suspend for up to 24 hours.");
      }
      untilAt = at.toISOString();
    }

    await gatewayQuery(ctx.claims, "chapchap_admin_profile", { target, op, why, until_at: untilAt });
    revalidatePath("/admin/users");
    revalidatePath(`/admin/users/${target}`);
    return { op };
  },
});

export const editProfileAction = guardedAction({
  permission: "users.warn",
  schema: z.object({
    target: uuid,
    display_name: z.preprocess(field, z.string().min(1, "Display name is required").max(80)),
    description: z.preprocess(field, z.string().max(500).optional()),
    reason: reasonField,
  }),
  handler: async (ctx, input) => {
    const { target, display_name, description, reason: why } = input as { target: string; display_name: string; description?: string; reason: string };
    await gatewayQuery(ctx.claims, "chapchap_admin_profile_edit", { target, new_name: display_name, new_description: description || null, why });
    revalidatePath(`/admin/users/${target}`);
    return { target };
  },
});

export const postAction = guardedAction({
  permission: "posts.moderate",
  schema: z.object({ target: uuid, op: z.enum(["hide", "unhide", "feature", "unfeature", "delete", "restore"]), reason: reasonField }),
  handler: async (ctx, input) => {
    const { target, op, reason: why } = input as { target: string; op: string; reason: string };
    if (["delete", "restore"].includes(op) && !can(ctx.identity.role, "posts.delete")) throw new ActionDenied("forbidden", "Only an admin can delete or restore content.");
    if (["feature", "unfeature"].includes(op) && !can(ctx.identity.role, "posts.feature")) throw new ActionDenied("forbidden", "Only an admin can feature content.");
    await gatewayQuery(ctx.claims, "chapchap_admin_post", { target, op, why });
    revalidatePath("/admin/posts");
    revalidatePath(`/admin/posts/${target}`);
    return { op };
  },
});

export const mediaAction = guardedAction({
  permission: "posts.moderate",
  schema: z.object({ target: uuid, op: z.enum(["hide", "restore"]), reason: reasonField }),
  handler: async (ctx, input) => {
    const { target, op, reason: why } = input as { target: string; op: string; reason: string };
    await gatewayQuery(ctx.claims, "chapchap_admin_media", { target, op, why });
    revalidatePath("/admin/media");
    return { op };
  },
});

export const assignReportAction = guardedAction({
  permission: "reports.decide",
  schema: z.object({ target: uuid, assignee: z.string().uuid().or(z.literal("")).optional(), reason: reasonField }),
  handler: async (ctx, input) => {
    const { target, assignee, reason: why } = input as { target: string; assignee?: string; reason: string };
    await gatewayQuery(ctx.claims, "chapchap_admin_report_assign", { target, assignee: assignee || null, why });
    revalidatePath("/admin/reports");
    revalidatePath(`/admin/reports/${target}`);
    return { assigned: assignee || null };
  },
});

export const decideReportAction = guardedAction({
  permission: "reports.decide",
  schema: z.object({
    target: uuid,
    kind: z.enum(["report", "appeal"]),
    decision: z.enum(["resolved", "dismissed", "upheld", "reversed"]),
    response: z.preprocess(field, z.string().min(4, "Write the outcome the reporter will see").max(2000)),
    reason: reasonField,
  }),
  handler: async (ctx, input) => {
    const parsed = input as { target: string; kind: "report" | "appeal"; decision: string; response: string; reason: string };
    if (parsed.kind === "appeal" && !["upheld", "reversed"].includes(parsed.decision)) throw new ActionDenied("conflict", "An appeal is upheld or reversed.");
    if (parsed.kind === "report" && !["resolved", "dismissed"].includes(parsed.decision)) throw new ActionDenied("conflict", "A report is resolved or dismissed.");
    await gatewayQuery(ctx.claims, "chapchap_admin_case", { target: parsed.target, kind: parsed.kind, decision: parsed.decision, response: parsed.response, why: parsed.reason });
    revalidatePath("/admin/reports");
    revalidatePath(`/admin/reports/${parsed.target}`);
    return { decision: parsed.decision };
  },
});

export const messageAction = guardedAction({
  permission: "dm.read",
  schema: z.object({ target: uuid, op: z.enum(["hide", "delete", "restore"]), reason: reasonField }),
  handler: async (ctx, input) => {
    const { target, op, reason: why } = input as { target: string; op: string; reason: string };
    await gatewayQuery(ctx.claims, "chapchap_admin_message", { target, op, why });
    revalidatePath("/admin/messages");
    return { op };
  },
});
