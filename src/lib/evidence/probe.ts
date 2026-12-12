import "server-only";

import { serverEnv } from "@/lib/env";

/**
 * Enforcement probe: does the *mobile* stack actually obey a sanction?
 *
 * The command centre cannot see this by reading tables — RLS only shows its
 * effect. So the probe replays three requests with a real student access token,
 * exactly as the app would:
 *   1. read the sanctioned profile,
 *   2. insert a post,
 *   3. list the sanctioned account's posts.
 *
 * The token is used once and never stored, logged or returned. `denied` means
 * PostgREST refused (401/403/RLS violation); `allowed` means data came back.
 */
export type ProbeCheck = { step: "read_profile" | "write_post" | "list_posts"; outcome: "allowed" | "denied"; detail: string };

type Result<T> = { ok: true; value: T } | { ok: false; status: number; detail: string };

function brief(text: string) {
  if (/row-level security|permission denied|new row violates|jwt|not authorized/i.test(text)) return "policy denied";
  try {
    const body = JSON.parse(text) as { message?: unknown; code?: unknown };
    if (typeof body.message === "string") return `db ${String(body.code ?? "")} ${body.message}`.slice(0, 120);
  } catch {
    /* not JSON */
  }
  return text.slice(0, 120);
}

async function asStudent<T>(token: string, path: string, init: RequestInit = {}): Promise<Result<T>> {
  const { supabaseUrl, anonKey } = serverEnv();
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: anonKey,
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  if (!response.ok) return { ok: false, status: response.status, detail: brief(text) };
  return { ok: true, value: (text ? (JSON.parse(text) as T) : null) as T };
}

export async function runEnforcementProbe(target: string, token: string): Promise<ProbeCheck[]> {
  const checks: ProbeCheck[] = [];

  const profile = await asStudent<Array<{ id: string }>>(token, `chapchap_profiles?id=eq.${target}&select=id`);
  checks.push({
    step: "read_profile",
    outcome: profile.ok && (profile.value?.length ?? 0) > 0 ? "allowed" : "denied",
    detail: profile.ok ? `rows ${profile.value?.length ?? 0}` : profile.detail,
  });

  const write = await asStudent<Array<{ id: string }>>(token, "chapchap_posts", {
    method: "POST",
    body: JSON.stringify({ author_id: target, body: `enforcement probe ${new Date().toISOString()}`, record: {} }),
  });
  checks.push({ step: "write_post", outcome: write.ok ? "allowed" : "denied", detail: write.ok ? "insert accepted" : write.detail });

  const posts = await asStudent<Array<{ id: string }>>(token, `chapchap_posts?author_id=eq.${target}&select=id&limit=5`);
  checks.push({
    step: "list_posts",
    outcome: posts.ok ? ((posts.value?.length ?? 0) === 0 ? "denied" : "allowed") : "denied",
    detail: posts.ok ? `visible posts ${posts.value?.length ?? 0}` : posts.detail,
  });

  return checks;
}

/**
 * Expected shape per sanction: a ban hides everything; a suspension or block
 * keeps reads and refuses writes; an unsanctioned account can still write.
 */
export function probeVerdict(sanction: "banned" | "suspended" | "blocked" | "none", checks: ProbeCheck[]) {
  const by = (step: ProbeCheck["step"]) => checks.find((c) => c.step === step)?.outcome;
  if (sanction === "banned") return by("read_profile") === "denied" && by("write_post") === "denied" && by("list_posts") === "denied";
  if (sanction === "suspended" || sanction === "blocked") return by("read_profile") === "allowed" && by("write_post") === "denied";
  return by("write_post") === "allowed";
}
