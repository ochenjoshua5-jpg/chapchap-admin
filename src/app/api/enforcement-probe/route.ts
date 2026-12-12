import { NextResponse } from "next/server";
import { z } from "zod";

import { gatewayClaims } from "@/lib/auth/claims";
import { can } from "@/lib/auth/policy";
import { readSession } from "@/lib/auth/session";
import { data } from "@/lib/data/moderation";
import { probeVerdict, runEnforcementProbe } from "@/lib/evidence/probe";
import { gatewayQuery } from "@/lib/gateway/client";

/**
 * POST /api/enforcement-probe
 *
 * Operator-supplied, single-use student token; the token never leaves this
 * request, is never logged, and is not returned. The outcome is written to the
 * audit log as `enforcement.probe` (migration 021) and returned as JSON.
 */
const input = z.object({
  target: z.uuid(),
  token: z.string().min(20).max(4096),
  why: z.string().trim().min(8).max(500),
});

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  }
  const session = await readSession();
  if (session.mfa !== "verified" || !session.identity) {
    return NextResponse.json({ error: "Sign in with a second factor." }, { status: 401 });
  }
  if (!can(session.identity.role, "users.warn")) {
    return NextResponse.json({ error: "Your role cannot run enforcement checks." }, { status: 403 });
  }
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "A target, a student token and a reason of at least 8 characters are required." }, { status: 400 });
  }
  const { target, token, why } = parsed.data;

  try {
    const account = await data.user(gatewayClaims(session.claims), target);
    if (account.error || !account.data) {
      return NextResponse.json({ error: "That account is not in your scope." }, { status: 404 });
    }
    const profile = account.data.profile;
    const sanction = profile.banned ? "banned" : profile.suspended_until && new Date(profile.suspended_until) > new Date() ? "suspended" : profile.blocked ? "blocked" : "none";
    const checks = await runEnforcementProbe(target, token);
    const passed = probeVerdict(sanction, checks);
    await gatewayQuery(gatewayClaims(session.claims), "chapchap_admin_audit_probe", { target, why, result: { sanction, passed, checks } });
    return NextResponse.json({ sanction, passed, checks }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The check could not be completed." }, { status: 503 });
  }
}
