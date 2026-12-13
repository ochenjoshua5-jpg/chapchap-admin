"use client";

import { ActionDialog } from "@/components/moderation/action-dialog";
import { messageAction } from "@/lib/actions/moderation";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import type { UserRow } from "@/lib/data/moderation";

export function MessageRow({ message, participants }: { message: { id: string; sender_id: string; rev: number; text: string; sent_at: string; moderator_hidden_at: string | null; moderator_deleted_at: string | null }; participants: UserRow[] }) {
  const sender = participants.find((p) => p.id === message.sender_id);
  const moderated = Boolean(message.moderator_hidden_at || message.moderator_deleted_at);
  return (
    <div className={`rounded-lg border p-3 ${moderated ? "border-[color:var(--warning,#b45309)]/40 bg-muted/50" : "border-border"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          @{sender?.handle ?? message.sender_id.slice(0, 8)} <span className="font-normal text-muted-foreground">· rev {message.rev} · {formatDate(message.sent_at)}</span>
        </p>
        <div className="flex items-center gap-2">
          {message.moderator_deleted_at && <Badge variant="destructive">Deleted</Badge>}
          {message.moderator_hidden_at && <Badge variant="warning">Hidden</Badge>}
          <ActionDialog
            label={moderated ? "Restore" : "Hide"}
            title={moderated ? "Restore message" : "Hide message"}
            description={moderated ? "Makes the message visible to both participants again." : "Removes the message from both participants' threads. Reversible."}
            action={messageAction}
            variant={moderated ? "outline" : "secondary"}
            extra={{ target: message.id, op: moderated ? "restore" : "hide" }}
          />
          {!message.moderator_deleted_at && (
            <ActionDialog
              label="Delete"
              title="Delete message"
              description="Permanently removes the message from the thread for both participants."
              action={messageAction}
              variant="destructive"
              confirmText="Delete this message for both participants?"
              extra={{ target: message.id, op: "delete" }}
            />
          )}
        </div>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">{message.text}</p>
    </div>
  );
}
