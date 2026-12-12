"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/actions/result";

/**
 * Reason-required command dialog. The reason field is mandatory in the UI and
 * again in zod and again in Postgres, so an action can never be logged with an
 * empty justification.
 */
export type CommandField = { name: string; label: string; type?: "text" | "datetime-local" | "textarea" | "hidden"; defaultValue?: string; required?: boolean; placeholder?: string };
export type CommandOption = { value: string; label: string; destructive?: boolean };

export function ActionDialog({
  label,
  title,
  description,
  action,
  fields = [],
  extra,
  variant = "outline",
  confirmText,
  options,
}: {
  label: string;
  title: string;
  description: string;
  action: (form: FormData) => Promise<ActionResult<unknown>>;
  fields?: CommandField[];
  extra?: Record<string, string>;
  variant?: "outline" | "destructive" | "secondary";
  confirmText?: string;
  options?: CommandOption[];
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <span className="inline-block">
      <Button type="button" size="sm" variant={variant} onClick={() => { setOpen(true); setError(null); setDone(false); }} aria-haspopup="dialog">
        {label}
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl">
            <h2 className="text-base font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
            {done ? (
              <div className="mt-4 space-y-3">
                <p role="status" className="rounded-lg border border-[color:var(--success)]/40 bg-success/10 px-3 py-2 text-sm">
                  Applied and written to the audit log.
                </p>
                <Button onClick={() => setOpen(false)}>Done</Button>
              </div>
            ) : (
              <form
                className="mt-4 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  if (confirmText && !window.confirm(confirmText)) return;
                  startTransition(async () => {
                    // Only the input named `op` is ever applied; the server re-validates it.
                    const result = await action(data);
                    if (result.ok) {
                      setDone(true);
                      setError(null);
                      router.refresh();
                    } else {
                      setError(result.fields ? Object.values(result.fields).flat().join(" ") || result.error : result.error);
                    }
                  });
                }}
              >
                {options && (
                  <div className="space-y-1">
                    <Label htmlFor="op">Action</Label>
                    <select id="op" name="op" required className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                      {options.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {Object.entries(extra ?? {}).map(([name, value]) => (
                  <input key={name} type="hidden" name={name} value={value} />
                ))}
                {fields.some((f) => f.type === "datetime-local") && (
                  <input type="hidden" name="offset" value={String(new Date().getTimezoneOffset())} />
                )}
                {fields.map((field) =>
                  field.type === "hidden" ? (
                    <input key={field.name} type="hidden" name={field.name} value={field.defaultValue ?? ""} />
                  ) : (
                    <div key={field.name} className="space-y-1">
                      <Label htmlFor={field.name}>{field.label}</Label>
                      {field.type === "datetime-local" ? (
                        <Input id={field.name} name={field.name} type="datetime-local" defaultValue={field.defaultValue} required={field.required ?? true} />
                      ) : field.type === "textarea" ? (
                        <Textarea id={field.name} name={field.name} defaultValue={field.defaultValue} required={field.required ?? true} placeholder={field.placeholder} maxLength={2000} />
                      ) : (
                        <Input id={field.name} name={field.name} type={field.type ?? "text"} defaultValue={field.defaultValue} required={field.required ?? true} placeholder={field.placeholder} />
                      )}
                    </div>
                  ),
                )}
                <div className="space-y-1">
                  <Label htmlFor="reason">Reason (stored in the audit log)</Label>
                  <Textarea id="reason" name="reason" required minLength={4} maxLength={500} placeholder="Why is this action being taken?" />
                </div>
                {error && (
                  <p role="alert" className="rounded-lg border border-[color:var(--destructive)]/40 bg-destructive/10 px-3 py-2 text-sm">
                    {error}
                  </p>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
                    Cancel
                  </Button>
                  <Button type="submit" variant={variant === "destructive" ? "destructive" : "default"} disabled={pending}>
                    {pending ? "Applying…" : title}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
