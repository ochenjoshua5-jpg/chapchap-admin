"use client";

import { ContentState } from "@/components/moderation/status";
import { ActionDialog } from "@/components/moderation/action-dialog";
import { mediaAction } from "@/lib/actions/moderation";
import type { Role } from "@/components/moderation/types";

/**
 * Media is identified by its content-addressed path. The command centre does not
 * proxy image bytes: a preview would need a staff storage read policy plus its own
 * audit verb, and neither exists yet (see ASSUMPTIONS.md). Moderators act on the
 * metadata and the attached-post count, which is what the API exposes.
 */
export function MediaCard({
  blob,
  role,
}: {
  blob: { id: string; path: string; content_type: string; size: number; hidden_at: string | null };
  role?: Role;
}) {
  const hash = blob.path.split("/")[1] ?? blob.path;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{blob.content_type}</span>
        <ContentState hidden_at={blob.hidden_at} deleted_at={null} featured={false} />
      </div>
      <p className="break-all font-mono text-xs text-muted-foreground">{hash}</p>
      <p className="text-xs text-muted-foreground">
        {(blob.size / 1024).toFixed(1)} KB · owner {blob.path.split("/")[0]?.slice(0, 8)}…
      </p>
      {role && (
        <ActionDialog
          label={blob.hidden_at ? "Unhide" : "Hide"}
          title={blob.hidden_at ? "Unhide media" : "Hide media"}
          description="Hides this file from every feed. The object stays in storage."
          action={mediaAction}
          variant={blob.hidden_at ? "outline" : "secondary"}
          extra={{ target: blob.id, op: blob.hidden_at ? "restore" : "hide" }}
        />
      )}
    </div>
  );
}
