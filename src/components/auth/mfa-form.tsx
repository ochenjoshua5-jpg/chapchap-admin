"use client";

import { KeyRound, LifeBuoy, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { z } from "zod";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createBrowserSupabase } from "@/lib/supabase/browser";

const code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator");

export type Factor = { id: string; friendlyName: string | null };

export function MfaForm({ factors, next }: { factors: Factor[]; next: string }) {
  const router = useRouter();
  const [selected, setSelected] = useState(factors[0]?.id ?? "");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const verify = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = code.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid code");
      return;
    }
    setError(null);
    startTransition(async () => {
      let supabase: ReturnType<typeof createBrowserSupabase>;
      try {
        supabase = createBrowserSupabase();
      } catch {
        setError("Supabase is not configured for this deployment.");
        return;
      }
      const { error: challengeError } = await supabase.auth.mfa.challengeAndVerify({ factorId: selected, code: parsed.data });
      if (challengeError) {
        setError("That code was not accepted. Wait for the next code and try again.");
        return;
      }
      router.replace(next);
      router.refresh();
    });
  };

  if (factors.length === 0) {
    return (
      <div className="space-y-4">
        <Alert variant="warning">
          <ShieldCheck aria-hidden className="size-4" />
          <div>
            <AlertTitle>An authenticator is required</AlertTitle>
            <AlertDescription className="mt-1">
              TOTP two-factor authentication is mandatory for staff. A super admin must reset your access or help you enrol a new authenticator.
            </AlertDescription>
          </div>
        </Alert>
        <Button asChild variant="outline" className="w-full">
          <a href="/mfa/lost">
            <LifeBuoy aria-hidden /> I lost my authenticator
          </a>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={verify} className="space-y-4" noValidate>
      {error && (
        <Alert variant="destructive">
          <AlertDescription className="text-foreground">{error}</AlertDescription>
        </Alert>
      )}
      {factors.length > 1 && (
        <div className="space-y-1.5">
          <Label htmlFor="factor">Authenticator</Label>
          <select id="factor" value={selected} onChange={(e) => setSelected(e.target.value)} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
            {factors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.friendlyName ?? "Authenticator app"}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="code">6-digit code</Label>
        <Input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
          aria-invalid={Boolean(error)}
          required
        />
        <p className="text-xs text-muted-foreground">Codes rotate every 30 seconds. Paste is disabled to discourage shared codes.</p>
      </div>
      <Button type="submit" className="w-full" disabled={pending}>
        <KeyRound aria-hidden />
        {pending ? "Verifying…" : "Verify and continue"}
      </Button>
      <Button asChild variant="ghost" className="w-full">
        <a href="/mfa/lost">Lost your authenticator?</a>
      </Button>
    </form>
  );
}
