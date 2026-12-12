"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Response = { sanction: string; passed: boolean; checks: Array<{ step: string; outcome: string; detail: string }> };

/**
 * Runs the real mobile path with a single-use student token supplied by the
 * operator. Nothing is stored but the *outcome*, which is written to the audit log
 * as `enforcement.probe` together with the reason.
 */
export function EnforcementProbe({ target }: { target: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const token = String(form.get("token") ?? "").trim();
        const why = String(form.get("why") ?? "").trim();
        startTransition(async () => {
          setError(null);
          const response = await fetch("/api/enforcement-probe", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ target, token, why }),
          });
          const body = (await response.json().catch(() => ({}))) as Partial<Response> & { error?: string };
          if (!response.ok || !body.checks) {
            setResult(null);
            setError(body.error ?? "The check failed.");
            return;
          }
          setResult(body as Response);
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="token">Student access token (used once, never stored)</Label>
        <Input id="token" name="token" type="password" autoComplete="off" spellCheck={false} required />
      </div>
      <div className="space-y-1">
        <Label htmlFor="why">Reason</Label>
        <Textarea id="why" name="why" minLength={8} maxLength={500} required placeholder="e.g. verifying the ban applied in report #1042" />
      </div>
      {error && (
        <p role="alert" className="text-sm text-[color:var(--destructive)]">
          {error}
        </p>
      )}
      {result && (
        <div role="status" className="space-y-1 rounded-lg border border-border bg-muted/40 p-3 text-sm">
          <p className="font-medium">
            {result.passed ? "Enforcement confirmed" : "Enforcement NOT confirmed"} for {result.sanction}
          </p>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {result.checks.map((check) => (
              <li key={check.step}>
                {check.step}: <strong>{check.outcome}</strong> — {check.detail}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {pending ? "Checking…" : "Run enforcement check"}
      </Button>
    </form>
  );
}
