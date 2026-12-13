import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { MfaForm } from "@/components/auth/mfa-form";
import { SignOutPanel } from "@/components/auth/mfa-gate";
import { readSession, sessionState } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Two-factor authentication" };
export const dynamic = "force-dynamic";

export default async function MfaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = typeof params.next === "string" && params.next.startsWith("/") && !params.next.startsWith("//") ? params.next : "/admin";

  const session = await readSession();
  const state = sessionState(session);
  if (state.status === "unauthenticated" || state.status === "anonymous") redirect("/login");
  // Non-staff accounts must not be able to complete MFA and wander into the shell.
  if (session.mfa === "verified" && session.identity) redirect(next);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.mfa.listFactors();
  const totp = (data?.totp ?? []).filter((f) => f.status === "verified");

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Two-factor authentication</h1>
        <p className="text-sm text-muted-foreground">
          {session.email ? <span className="font-medium text-foreground">{session.email}</span> : "Your account"} · enter the current code from your authenticator app.
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-[color:var(--destructive)]/40 bg-destructive/10 px-4 py-3 text-sm">
          Could not load your authenticators. Refresh, or sign out and try again.
        </p>
      )}
      {session.mfa === "verified" && !session.identity ? (
        <div className="space-y-4">
          <p className="rounded-lg border border-[color:var(--warning)]/40 bg-warning/10 px-4 py-3 text-sm">
            Two-factor authentication is complete, but this account has no active staff role. Staff access is provisioned separately by a super admin.
          </p>
          <SignOutPanel reason="not_staff" />
        </div>
      ) : (
        <MfaForm factors={totp.map((f) => ({ id: f.id, friendlyName: f.friendly_name ?? null }))} next={next} />
      )}
    </div>
  );
}
