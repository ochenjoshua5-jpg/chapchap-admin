import { NextResponse } from "next/server";

import { readSession } from "@/lib/auth/session";
import { gatewayClaims } from "@/lib/auth/claims";
import { can } from "@/lib/auth/policy";
import { callGateway } from "@/lib/gateway/client";

/**
 * Evidence export for a private conversation.
 *
 * GET is used because the browser must download a file, but it is not a silent
 * read: a written reason is mandatory, the request is same-origin only, and the
 * database writes a `dm.export` audit row containing the message ids exported
 * *before* the file is returned. The response is a text file, never HTML.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Cross-origin exports are not allowed." }, { status: 403 });
  }

  const session = await readSession();
  if (session.mfa !== "verified" || !session.identity || !session.identity.userId) {
    return NextResponse.json({ error: "Sign in with a second factor to export evidence." }, { status: 401 });
  }
  if (!can(session.identity.role, "dm.read")) {
    return NextResponse.json({ error: "Your role cannot export private messages." }, { status: 403 });
  }

  const id = (await params).id;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Unknown conversation." }, { status: 404 });
  }
  const why = new URL(request.url).searchParams.get("why")?.trim() ?? "";
  if (why.length < 8) {
    return NextResponse.json({ error: "A written reason of at least 8 characters is required to export." }, { status: 400 });
  }

  try {
    const rows = await callGateway<{ chapchap_admin_dm_export: unknown }>(gatewayClaims(session.claims), "chapchap_admin_dm_export", { conversation: id, why });
    const payload = rows[0]?.chapchap_admin_dm_export;
    if (!payload) return NextResponse.json({ error: "Nothing to export." }, { status: 404 });
    const body = [
      "ChapChap Command Centre — private-message evidence export",
      `exported_by: ${session.identity.userId} (${session.identity.role})`,
      `reason: ${why}`,
      `conversation: ${id}`,
      `generated: ${new Date().toISOString()}`,
      "This export is recorded in the append-only audit log as dm.export.",
      "",
      JSON.stringify(payload, null, 2),
      "",
    ].join("\n");
    return new NextResponse(body, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "content-disposition": `attachment; filename="conversation-${id}.txt"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    return NextResponse.json({ error: code === "forbidden" ? "Not permitted." : "Export failed." }, { status: code === "forbidden" ? 403 : 503 });
  }
}

function methodNotAllowed() {
  return NextResponse.json({ error: "Evidence export only supports GET." }, { status: 405, headers: { allow: "GET" } });
}

// Every other verb is refused explicitly rather than falling through to a page.
export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
