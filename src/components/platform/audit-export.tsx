"use client";

import { Download } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/**
 * CSV export is a separate, deliberately awkward action: a written reason is
 * mandatory, the file is downloaded by the browser (so the route can stream it
 * with `content-disposition`), and the request is logged as `audit.export` before
 * the bytes leave the server. The link is built in the browser so filters and the
 * reason travel together without a hidden server action.
 */
export function AuditExport({ filters }: { filters: Record<string, string | undefined> }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("");
  const [error, setError] = useState<string | null>(null);

  const href = () => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    params.set("why", why.trim());
    return `/admin/audit/export?${params.toString()}`;
  };

  return (
    <div className="inline-block">
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Download aria-hidden /> Export CSV
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Export the audit log">
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl">
            <h2 className="text-base font-semibold">Export the filtered log</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              The current filters are applied and capped at 50 000 rows. Your identity, the filters and this reason are written to the log as <code>audit.export</code>{" "}
              before the file is produced.
            </p>
            <form
              className="mt-4 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (why.trim().length < 8) {
                  setError("State who needs this and why (at least 8 characters).");
                  return;
                }
                setError(null);
                window.location.assign(href());
                setOpen(false);
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="export-why">Reason for the export</Label>
                <Textarea id="export-why" value={why} onChange={(event) => setWhy(event.target.value)} rows={3} maxLength={500} required minLength={8} />
              </div>
              {error && (
                <p role="alert" className="text-sm text-[color:var(--destructive)]">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">Download</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
