"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionDenied, guardedAction } from "@/lib/actions/guard";
import { gatewayQuery } from "@/lib/gateway/client";

/**
 * Platform commands (migration 022). Same contract as the moderation actions:
 * session + TOTP + role are re-verified, the payload is validated with zod, and
 * exactly one audited gateway RPC runs — which authorizes again in Postgres and
 * writes the audit row. Every mutation demands a written reason.
 */

const reason = z.string().trim().min(4, "Give a reason of at least 4 characters").max(500, "Keep the reason under 500 characters");
const uuid = z.uuid("Pick a valid record");
const field = (value: unknown) => (typeof value === "string" ? value.trim() : value);
const reasonField = z.preprocess(field, reason);
const minutes = z.coerce.number().int().min(-840).max(840).default(0);

/** Convert a naive `datetime` input, interpreted at the operator's UTC offset. */
function localToUtc(value: string | undefined, offsetMinutes: number): string | null {
  if (!value) return null;
  const naive = new Date(`${value}Z`);
  if (Number.isNaN(naive.getTime())) return null;
  return new Date(naive.getTime() + offsetMinutes * 60_000).toISOString();
}

export const schoolUpsertAction = guardedAction({
  permission: "schools.manage",
  schema: z.object({ school: z.union([uuid, z.literal("")]).optional(), name: z.preprocess(field, z.string().min(1, "Name the school").max(120)), suffix: z.preprocess(field, z.string().min(2).max(32)), reason: reasonField }),
  handler: async (ctx, input) => {
    const { school, name, suffix, reason: why } = input as { school?: string; name: string; suffix: string; reason: string };
    await gatewayQuery(ctx.claims, "chapchap_admin_school_upsert", { school: school || null, name, suffix, why });
    revalidatePath("/admin/schools");
    return { name };
  },
});

export const schoolArchiveAction = guardedAction({
  permission: "schools.manage",
  schema: z.object({ school: uuid, op: z.enum(["archive", "restore"]), reason: reasonField }),
  handler: async (ctx, input) => {
    const { school, op, reason: why } = input as { school: string; op: string; reason: string };
    await gatewayQuery(ctx.claims, "chapchap_admin_school_archive", { school, op, why });
    revalidatePath("/admin/schools");
    return { op };
  },
});

/**
 * Rotating a join code returns the secret exactly once. It is written to the audit
 * log as "configured / expires"; the value itself is never logged and never
 * stored in a recoverable form.
 */
export const schoolCodeAction = guardedAction({
  permission: "schools.codes",
  schema: z.object({ school: uuid, expires: z.preprocess(field, z.string().optional()), offset: minutes.optional(), reason: reasonField }),
  handler: async (ctx, input) => {
    const { school, expires, offset, reason: why } = input as { school: string; expires?: string; offset?: number; reason: string };
    if (!expires) throw new ActionDenied("conflict", "Choose when the code should expire.");
    const at = localToUtc(expires, offset ?? 0);
    if (!at) throw new ActionDenied("conflict", "Choose a valid expiry date and time.");
    if (new Date(at).getTime() <= Date.now()) throw new ActionDenied("conflict", "The expiry must be in the future.");
    const secret = await gatewayQuery<string>(ctx.claims, "chapchap_admin_school_code", { school, why, expires: at });
    revalidatePath("/admin/schools");
    return { secret, expires: at };
  },
});

export const announcementAction = guardedAction({
  permission: "announcements.publish",
  schema: z.object({
    school: z.union([uuid, z.literal("")]).optional(),
    title: z.preprocess(field, z.string().max(120).optional()),
    kind: z.enum(["notice", "maintenance", "safety"]).default("notice"),
    body: z.preprocess(field, z.string().min(1, "Write the announcement").max(4000)),
    reason: reasonField,
  }),
  handler: async (ctx, input) => {
    const { school, title, kind, body, reason: why } = input as { school?: string; title?: string; kind: "notice" | "maintenance" | "safety"; body: string; reason: string };
    ctx.requireSchool(school || null);
    const id = await gatewayQuery<string>(ctx.claims, "chapchap_admin_announcement", {
      school: school || null,
      message: body.trim(),
      why,
      p_title: (title ?? "").trim(),
      p_kind: kind,
    });
    revalidatePath("/admin/announcements");
    return { id };
  },
});

export const announcementWithdrawAction = guardedAction({
  permission: "announcements.publish",
  schema: z.object({ target: uuid, reason: reasonField }),
  handler: async (ctx, input) => {
    const { target, reason: why } = input as { target: string; reason: string };
    // `message` is unused on the withdraw branch but the RPC signature requires it.
    await gatewayQuery(ctx.claims, "chapchap_admin_announcement", { school: null, message: "withdrawn", why, withdraw: target });
    revalidatePath("/admin/announcements");
    return { target };
  },
});

export const guidelinePublishAction = guardedAction({
  permission: "announcements.publish",
  schema: z.object({ body: z.preprocess(field, z.string().min(1, "Write the guidelines").max(20000)), publish: z.enum(["on", "off"]).default("on"), reason: reasonField }),
  handler: async (ctx, input) => {
    const { body, publish, reason: why } = input as { body: string; publish: "on" | "off"; reason: string };
    const version = await gatewayQuery<number>(ctx.claims, "chapchap_admin_guideline_publish", { body, why, publish: publish === "on" });
    revalidatePath("/admin/guidelines");
    return { version };
  },
});

export const settingsUpdateAction = guardedAction({
  permission: "maintenance.manage",
  schema: z.object({ maintenance: z.union([z.literal("on"), z.literal("off"), z.literal("")]).optional(), notice: z.preprocess(field, z.string().max(500).optional()), reason: reasonField }),
  handler: async (ctx, input) => {
    const { maintenance, notice, reason: why } = input as { maintenance?: string; notice?: string; reason: string };
    await gatewayQuery(ctx.claims, "chapchap_admin_settings_update", {
      p_maintenance: maintenance === "on" ? true : maintenance === "off" ? false : null,
      p_notice: notice || null,
      why,
    });
    revalidatePath("/admin/settings");
    revalidatePath("/admin/maintenance");
    return { maintenance: maintenance ?? null };
  },
});

export const staffSetAction = guardedAction({
  permission: "staff.manage",
  schema: z.object({
    target: uuid,
    new_role: z.enum(["super_admin", "admin", "moderator"]),
    enabled: z.union([z.literal("on"), z.literal("off"), z.literal("")]).optional(),
    schools: z.union([z.string(), z.array(z.string())]).optional(),
    reason: reasonField,
  }),
  handler: async (ctx, input) => {
    const { target, new_role, enabled, schools, reason: why } = input as { target: string; new_role: "super_admin" | "admin" | "moderator"; enabled?: string; schools?: string | string[]; reason: string };
    const list = (Array.isArray(schools) ? schools : schools ? [schools] : []).filter(Boolean);
    if (new_role === "moderator" && list.length === 0 && enabled !== "off") {
      throw new ActionDenied("conflict", "A moderator needs at least one school.");
    }
    if (new_role !== "moderator" && list.length > 0) {
      throw new ActionDenied("conflict", "Only moderators are scoped to schools.");
    }
    await gatewayQuery(ctx.claims, "chapchap_admin_staff_set", {
      target,
      new_role,
      enabled: enabled !== "off",
      schools: list.length > 0 ? list : null,
      why,
    });
    revalidatePath("/admin/staff");
    revalidatePath("/admin/access");
    return { target, role: new_role };
  },
});
