import * as React from "react";

import { cn } from "@/lib/utils";

export function PageBody({ className, ...props }: React.ComponentProps<"main">) {
  return <main id="main" className={cn("flex-1 space-y-5 p-4 sm:p-6", className)} {...props} />;
}
export function PageHeaderActions({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)} {...props} />;
}
export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
