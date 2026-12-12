"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { createBrowserSupabase } from "@/lib/supabase/browser";

/** Signs out a session that must not proceed (non-staff, or MFA enrolment missing). */
export function SignOutPanel({ reason }: { reason: "not_staff" | "no_factor" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            try {
              const supabase = createBrowserSupabase();
              await supabase.auth.signOut({ scope: "local" });
              router.replace(reason === "not_staff" ? "/login?error=not_staff" : "/login?signed_out=1");
              router.refresh();
            } catch {
              setFailed(true);
            }
          })
        }
        className="h-10 w-full rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
      >
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {failed && <p className="text-xs text-[color:var(--destructive)]">Could not reach the auth service. Close the browser to clear this session.</p>}
    </div>
  );
}

/** If the session already satisfies AAL2, skip the challenge screen. */
export function useHasAal2() {
  const [state, setState] = useState<"unknown" | "yes" | "no">("unknown");
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const supabase = createBrowserSupabase();
        const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (!cancelled) setState(data?.currentLevel === "aal2" ? "yes" : "no");
      } catch {
        if (!cancelled) setState("no");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
