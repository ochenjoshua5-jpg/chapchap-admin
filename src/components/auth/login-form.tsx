"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { z } from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createBrowserSupabase } from "@/lib/supabase/browser";

const schema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

type Values = z.infer<typeof schema>;

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(notice ?? null);
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Values;
    const parsed = schema.safeParse(values);
    setErrors(parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [i.path[0], i.message])));
    if (!parsed.success) return;
    setFormError(null);
    startTransition(async () => {
      let supabase: ReturnType<typeof createBrowserSupabase>;
      try {
        supabase = createBrowserSupabase();
      } catch {
        setFormError("Supabase is not configured for this deployment.");
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({ email: values.email, password: values.password });
      if (error) {
        // Never echo the raw Auth error: it can reveal whether an account exists.
        setFormError("Email or password is incorrect, or the account is not permitted here.");
        return;
      }
      router.replace(`/mfa?next=${encodeURIComponent(next)}`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {formError && (
        <Alert variant="destructive">
          <AlertDescription className="text-foreground">{formError}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="email">Staff email</Label>
        <Input id="email" name="email" type="email" autoComplete="username webauthn" inputMode="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "email-error" : undefined} required />
        {errors.email && (
          <p id="email-error" className="text-xs text-[color:var(--destructive)]">
            {errors.email}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "password-error" : undefined} required />
        {errors.password && (
          <p id="password-error" className="text-xs text-[color:var(--destructive)]">
            {errors.password}
          </p>
        )}
      </div>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Signing in…" : "Continue"}
      </Button>
      <input type="hidden" name="next" value={next} />
    </form>
  );
}
