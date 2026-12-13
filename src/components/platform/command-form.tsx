"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

/**
 * Multi-field platform command form (school row, announcement, settings, staff).
 * Like every other command it is reason-gated: the reason is mandatory in the UI,
 * validated in zod, and stored by Postgres in the audit row. The result of a
 * command is never assumed — whatever Postgres returns (like a one-time join
 * code) is shown exactly once and then discarded on close.
 */
export type CommandSelect = { name: string; label: string; options: Array<{ value: string; label: string }>; defaultValue?: string };
export type CommandInput = { name: string; label: string; type?: "text" | "textarea" | "datetime-local" | "hidden" | "number" | "password"; defaultValue?: string; placeholder?: string; required?: boolean; help?: string };

export function CommandForm({
  label = "New",
  title,
  description,
  action,
  extra,
  inputs = [],
  selects = [],
  checkboxes = [],
  checkboxColumns = 1,
  secretLabel,
  variant = "default",
}: {
  label?: string;
  title: string;
  description?: string;
  action: (form: FormData) => Promise<{ ok: boolean; data?: unknown; error?: string; fields?: Record<string, string[]> }>;
  extra?: Record<string, string>;
  inputs?: CommandInput[];
  selects?: CommandSelect[];
  checkboxes?: Array<{ name: string; label: string; defaultChecked?: boolean }>;
  checkboxColumns?: 1 | 2;
  /** When the command returns `{ secret }`, show it once with this caption. */
  secretLabel?: string;
  variant?: "default" | "outline" | "secondary" | "destructive";
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const close = () => {
    setOpen(false);
    setSecret(null);
    setDone(false);
    setError(null);
  };

  return (
    <span className="inline-block">
      <Button type="button" size="sm" variant={variant} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {label}
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-xl">
            <h2 className="text-base font-semibold">{title}</h2>
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
            {done ? (
              <div className="mt-4 space-y-3">
                <p role="status" className="rounded-lg border border-[color:var(--success)]/40 bg-success/10 px-3 py-2 text-sm">
                  Applied and written to the audit log.
                </p>
                {secret && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{secretLabel ?? "One-time value"}</p>
                    <output className="block break-all rounded-md border border-border bg-muted px-3 py-2 font-mono text-sm">{secret}</output>
                    <p className="text-xs text-muted-foreground">Shown once. Only a hash is stored; there is no way to read it again.</p>
                  </div>
                )}
                <Button onClick={close}>Done</Button>
              </div>
            ) : (
              <form
                className="mt-4 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  startTransition(async () => {
                    const result = await action(data);
                    if (result.ok) {
                      setDone(true);
                      setError(null);
                      const returned = result.data as { secret?: string } | undefined;
                      setSecret(returned?.secret ?? null);
                      router.refresh();
                    } else {
                      setError(result.fields ? Object.values(result.fields).flat().join(" ") || (result.error ?? "Failed") : (result.error ?? "Failed"));
                    }
                  });
                }}
              >
                {Object.entries(extra ?? {}).map(([name, value]) => (
                  <input key={name} type="hidden" name={name} value={value} />
                ))}
                {inputs.some((input) => input.type === "datetime-local") && (
                  <input type="hidden" name="offset" value={String(new Date().getTimezoneOffset())} />
                )}
                {selects.map((select) => (
                  <div key={select.name} className="space-y-1">
                    <Label htmlFor={select.name}>{select.label}</Label>
                    <Select id={select.name} name={select.name} defaultValue={select.defaultValue ?? select.options[0]?.value}>
                      {select.options.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
                {inputs.map((input) =>
                  input.type === "hidden" ? (
                    <input key={input.name} type="hidden" name={input.name} value={input.defaultValue ?? ""} />
                  ) : (
                    <div key={input.name} className="space-y-1">
                      <Label htmlFor={input.name}>{input.label}</Label>
                      {input.type === "textarea" ? (
                        <Textarea id={input.name} name={input.name} defaultValue={input.defaultValue} required={input.required ?? true} placeholder={input.placeholder} maxLength={20000} rows={6} />
                      ) : (
                        <Input
                          id={input.name}
                          name={input.name}
                          type={input.type ?? "text"}
                          defaultValue={input.defaultValue}
                          required={input.required ?? true}
                          placeholder={input.placeholder}
                        />
                      )}
                      {input.help && <p className="text-xs text-muted-foreground">{input.help}</p>}
                    </div>
                  ),
                )}
                {checkboxes.length > 0 && (
                  <div className={checkboxColumns === 2 ? "grid grid-cols-2 gap-1" : "space-y-1"}>
                    {checkboxes.map((box) => (
                      <label key={box.name} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name={box.name} value="on" defaultChecked={box.defaultChecked} className="size-4 rounded border-input" />
                        <span className="truncate">{box.label}</span>
                      </label>
                    ))}
                  </div>
                )}
                <div className="space-y-1">
                  <Label htmlFor="reason">Reason (stored in the audit log)</Label>
                  <Textarea id="reason" name="reason" required minLength={4} maxLength={500} placeholder="Why is this being changed?" />
                </div>
                {error && (
                  <p role="alert" className="rounded-lg border border-[color:var(--destructive)]/40 bg-destructive/10 px-3 py-2 text-sm">
                    {error}
                  </p>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="ghost" onClick={close} disabled={pending}>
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

/** A standalone panel used for the big single-field edits (guidelines, notice). */
export function CommandPanel({
  title,
  description,
  action,
  children,
  submitLabel = "Publish",
  extra,
}: {
  title: string;
  description: string;
  action: (form: FormData) => Promise<{ ok: boolean; error?: string; fields?: Record<string, string[]> }>;
  children: React.ReactNode;
  submitLabel?: string;
  extra?: Record<string, string>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            startTransition(async () => {
              const result = await action(data);
              if (result.ok) {
                setDone(true);
                setError(null);
                router.refresh();
              } else {
                setDone(false);
                setError(result.fields ? Object.values(result.fields).flat().join(" ") || (result.error ?? "Failed") : (result.error ?? "Failed"));
              }
            });
          }}
        >
          {Object.entries(extra ?? {}).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {children}
          <div className="space-y-1">
            <Label htmlFor="reason">Reason (stored in the audit log)</Label>
            <Textarea id="reason" name="reason" required minLength={4} maxLength={500} placeholder="Why is this being published?" />
          </div>
          {error && (
            <p role="alert" className="rounded-lg border border-[color:var(--destructive)]/40 bg-destructive/10 px-3 py-2 text-sm">
              {error}
            </p>
          )}
          {done && (
            <p role="status" className="rounded-lg border border-[color:var(--success)]/40 bg-success/10 px-3 py-2 text-sm">
              Saved and written to the audit log.
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : submitLabel}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
