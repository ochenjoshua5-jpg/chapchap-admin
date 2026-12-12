"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/**
 * Private-message reads need a written justification *before* the bytes are
 * fetched. The reason goes into the audit row, and the read is logged even if the
 * moderator closes the tab immediately afterwards.
 */
export function ReasonGate({ action, title, description, placeholder, cta = "Unlock and log access" }: { action: string; title: string; description: string; placeholder: string; cta?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("why");
            const why = typeof value === "string" ? value.trim() : "";
            if (why.length < 8) {
              setError("Explain what you are investigating, in at least 8 characters.");
              return;
            }
            const next = new URLSearchParams(params.toString());
            next.set("why", why);
            router.push(`${action}?${next.toString()}`);
          }}
        >
          <input type="hidden" name="action" value={action} />
          <div className="space-y-1">
            <Label htmlFor="why">Reason (visible in the audit log)</Label>
            <Textarea id="why" name="why" required minLength={8} maxLength={500} placeholder={placeholder} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-[color:var(--destructive)]">
              {error}
            </p>
          )}
          <Button type="submit">{cta}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
