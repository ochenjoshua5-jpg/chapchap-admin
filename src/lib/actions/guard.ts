import "server-only";

import { z } from "zod";

import { can, isStaffRole, type Permission, type StaffIdentity, type StaffRole } from "@/lib/auth/policy";
import { getSessionState } from "@/lib/auth/session";
import { GatewayError, type GatewayClaims } from "@/lib/gateway/client";
import type { VerifiedClaims } from "@/lib/auth/claims";
import { actionError, actionOk, fieldErrors, type ActionResult } from "@/lib/actions/result";

/**
 * Shared entry point for every server action.
 *
 * Order matters and is identical for all actions:
 *   1. re-verify the session (signature + Auth server), never trust the caller;
 *   2. require TOTP AAL2 staff identity from Postgres;
 *   3. require the static permission for this role;
 *   4. validate the payload with zod;
 *   5. run the handler (which calls one gateway RPC that authorizes *again*).
 *
 * The returned `claims` are the verified ones; handlers must forward these to
 * Postgres and never accept identity from the request body.
 */

export type ActionContext = {
  identity: StaffIdentity;
  claims: GatewayClaims;
  /** Narrow a moderator to a school before touching it. */
  requireSchool: (schoolId: string | null | undefined) => void;
};

export class ActionDenied extends Error {
  constructor(readonly code: "forbidden" | "conflict" | "internal", message: string) {
    super(message);
    this.name = "ActionDenied";
  }
}

type Handler<T> = (ctx: ActionContext, input: unknown) => Promise<T>;

export function guardedAction<TSchema extends z.ZodType, T>(options: {
  permission: Permission;
  schema: TSchema;
  handler: Handler<T>;
  /** Roles that may never perform this even if the permission table allows it. */
  roles?: StaffRole[];
}): (form: FormData | Record<string, unknown>) => Promise<ActionResult<T>> {
  return async (raw) => {
    const session = await getSessionState();
    if (session.status === "unauthenticated" || session.status === "anonymous") {
      return actionError("unauthorized", "Sign in to continue.");
    }
    if (session.status === "missing_mfa") {
      return actionError("mfa_required", "Two-factor authentication is required.");
    }
    if (session.status === "not_staff") {
      return actionError("forbidden", "This account does not have staff access.");
    }
    if (session.status === "unavailable") {
      return actionError("unavailable", "The command centre is temporarily unavailable.");
    }

    const { identity, claims } = session;
    if (!can(identity.role, options.permission) || (options.roles && !options.roles.includes(identity.role))) {
      return actionError("forbidden", "You do not have permission to do that.");
    }

    const parsed = options.schema.safeParse(raw instanceof FormData ? formRecord(raw) : raw);
    if (!parsed.success) {
      return actionError("validation", "Check the highlighted fields.", fieldErrors(parsed.error.issues));
    }

    const ctx: ActionContext = {
      identity,
      claims: claims as GatewayClaims,
      requireSchool: (schoolId) => {
        if (identity.role !== "moderator") return;
        const schools = schoolId ? [schoolId] : [];
        if (!schools.every((s) => identity.schools.includes(s))) {
          throw new ActionDenied("forbidden", "That school is outside your assigned scope.");
        }
      },
    };

    try {
      return actionOk(await options.handler(ctx, parsed.data));
    } catch (error) {
      if (error instanceof ActionDenied) {
        return actionError(error.code === "conflict" ? "conflict" : error.code === "internal" ? "internal" : "forbidden", error.message);
      }
      if (error instanceof GatewayError) {
        if (error.code === "forbidden") return actionError("forbidden", "Not permitted.");
        if (error.code === "invalid") return actionError("validation", "The request could not be completed.");
        return actionError("unavailable", "Try again shortly.");
      }
      console.error("[action] unhandled", error instanceof Error ? error.name : "unknown");
      return actionError("internal", "Something went wrong.");
    }
  };
}

function formRecord(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value !== "string") continue;
    const current = out[key];
    if (current === undefined) out[key] = value;
    else if (Array.isArray(current)) current.push(value);
    else out[key] = [current, value];
  }
  return out;
}

export function asStaffRole(value: string): StaffRole {
  if (!isStaffRole(value)) throw new ActionDenied("internal", "Unknown role");
  return value;
}

export type { VerifiedClaims };
