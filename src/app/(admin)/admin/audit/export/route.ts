import { NextResponse } from "next/server";

import { gatewayClaims } from "@/lib/auth/claims";
import { can } from "@/lib/auth/policy";
import { readSession } from "@/lib/auth/session";
import { callGateway } from "@/lib/gateway/client";
import { pruneRateLimits, rateLimit } from "@/lib/http/rate-limit";

/**
 * CSV export of the activity log.
 *
 * Three independent gates before a byte is produced: a verified AAL2 session, the
 * `audit.read` permission, and a written reason of at least 8 characters. The
 * gateway RPC then re-authorizes, writes the `audit.export` row (with the filters
 * and row count) and only then returns rows. The response escapes every cell, so
 * a reason containing a comma, quote or newline cannot break the CSV, and a reason
 * starting with `=` or `+` is neutralised against spreadsheet formula injection.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?Z?)?$/;

/** Quote every cell; prefix formula characters so a spreadsheet cannot evaluate them. */
function cell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function bad(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return bad("Cross-origin exports are not allowed.", 403);

  const session = await readSession();
  if (session.mfa !== "verified" || !session.identity || !session.identity.userId) {
    return bad("Sign in with a second factor to export the log.", 401);
  }
  if (!can(session.identity.role, "audit.read")) return bad("Your role cannot read the audit log.", 403);

  const url = new URL(request.url);
  const why = url.searchParams.get("why")?.trim() ?? "";
  if (why.length < 8 || why.length > 500) return bad("A written reason of at least 8 characters is required to export.", 400);

  const since = url.searchParams.get("since");
  const before = url.searchParams.get("before");
  const action = url.searchParams.get("action");
  const actor = url.searchParams.get("actor");
  if ((since && !ISO.test(since)) || (before && !ISO.test(before))) return bad("Dates must be ISO dates.", 400);
  if (actor && !UUID.test(actor)) return bad("Unknown actor.", 400);

  // Only a request that passed every gate counts against the limit, so a wrong
  // reason can never lock an operator out and a valid export is still capped.
  pruneRateLimits();
  const limit = rateLimit(`audit-export:${session.identity.userId}`, 5, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: "Too many exports. Try again shortly." }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  }

  try {
    const rows = await callGateway<{ chapchap_admin_audit_export: unknown }>(gatewayClaims(session.claims), "chapchap_admin_audit_export", {
      q: url.searchParams.get("q") || null,
      action: action || null,
      actor: actor || null,
      since: since || null,
      before: before || null,
      why,
    });
    const payload = rows[0]?.chapchap_admin_audit_export as { rows?: unknown[][]; count?: number; header?: string[] } | undefined;
    if (!payload || !Array.isArray(payload.rows)) return bad("Export failed.", 503);
    const header = payload.header ?? [];
    const body = [header.map(cell).join(","), ...payload.rows.map((row) => row.map(cell).join(",")), ""].join("\r\n");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return new NextResponse(body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="chapchap-audit-${stamp}.csv"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-audit-rows": String(payload.count ?? payload.rows.length),
        "x-exported-by": session.identity.userId,
      },
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "forbidden") return bad("Not permitted.", 403);
    if (code === "invalid") return bad("Narrow the filters and try again.", 400);
    return bad("Export failed.", 503);
  }
}

function methodNotAllowed() {
  return NextResponse.json({ error: "The audit export only supports GET." }, { status: 405, headers: { allow: "GET" } });
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
