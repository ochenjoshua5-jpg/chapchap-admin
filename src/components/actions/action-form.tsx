"use client";

import { useState, useTransition } from "react";

import type { ActionResult } from "@/lib/actions/result";

/**
 * Thin client shell for server actions. It intentionally knows nothing about
 * permissions: the action re-checks everything and its result is the only truth.
 * Pass a server action that already returns ActionResult.
 */
export type ActionFormProps = {
  action: (form: FormData) => Promise<ActionResult<unknown>>;
  children: React.ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  successMessage?: string;
  confirm?: string;
  resetOnSuccess?: boolean;
};

export function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel = "Working…",
  className,
  successMessage = "Saved.",
  confirm,
  resetOnSuccess = false,
}: ActionFormProps) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult<unknown> | null>(null);

  return (
    <form
      className={className}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        setResult(null);
        startTransition(async () => {
          const response = await action(data);
          setResult(response);
          if (response.ok && resetOnSuccess) form.reset();
        });
      }}
    >
      {children}
      {result && !result.ok && (
        <div role="alert" className="mt-3 space-y-1 rounded-lg border border-[color:var(--destructive)]/40 bg-destructive/10 px-3 py-2 text-sm">
          <p className="font-medium text-foreground">{result.error}</p>
          {result.fields && (
            <ul className="list-inside list-disc text-xs text-muted-foreground">
              {Object.entries(result.fields).map(([field, messages]) => (
                <li key={field}>
                  {field}: {messages.join(", ")}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {result?.ok && (
        <p role="status" className="mt-3 rounded-lg border border-[color:var(--success)]/40 bg-success/10 px-3 py-2 text-sm">
          {successMessage}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
      >
        {pending ? pendingLabel : submitLabel}
      </button>
    </form>
  );
}
