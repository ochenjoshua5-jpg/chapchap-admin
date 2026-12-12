import type { Metadata } from "next";

import { LoginForm } from "@/components/auth/login-form";
import { getSessionState } from "@/lib/auth/session";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = typeof params.next === "string" && params.next.startsWith("/") && !params.next.startsWith("//") ? params.next : "/admin";

  const state = await getSessionState();
  if (state.status === "ok") redirect(next);
  if (state.status === "missing_mfa") redirect("/mfa");

  const notice =
    state.status === "not_staff"
      ? "That account does not have staff access. Ask a super admin to provision it, or sign in with a staff account."
      : typeof params.error === "string"
        ? parseInt(params.error, 10) === 0
          ? "Sign-in failed. Check your email and password."
          : `Sign-in could not be completed (${params.error.replace(/[^a-z_]/gi, "").slice(0, 40)}).`
        : undefined;

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-sm text-muted-foreground">Use your staff account. You will be asked for your authenticator code.</p>
      </div>
      <LoginForm next={next} notice={notice} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        Sessions expire. Access is limited by your role and school scope, and requires a verified TOTP authenticator at every step.
      </p>
    </div>
  );
}
