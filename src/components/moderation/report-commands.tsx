"use client";

import { ActionDialog } from "@/components/moderation/action-dialog";
import { assignReportAction, decideReportAction } from "@/lib/actions/moderation";

/**
 * Case commands. Assignment is deliberately limited to "me" / "nobody" here: the
 * database accepts any active staff id, but the dashboard does not enumerate the
 * staff directory from the client, so it offers only what it can prove.
 */
export function ReportCommands({ target, status, selfId, assignedTo }: { target: string; status: string; selfId: string; assignedTo: string | null }) {
  const open = status === "open" || status === "under_review";
  return (
    <div className="space-y-3">
      {open ? (
        <div className="flex flex-wrap gap-2">
          {assignedTo !== selfId && <ActionDialog label="Assign to me" title="Assign report" description="Moves the report to under review so two moderators do not duplicate work." action={assignReportAction} extra={{ target, assignee: selfId }} />}
          {assignedTo && <ActionDialog label="Unassign" title="Unassign report" description="Returns the report to the shared queue." action={assignReportAction} extra={{ target, assignee: "" }} />}
          <ActionDialog
            label="Resolve"
            title="Resolve report"
            description="Record the decision. The reporter sees your response. Sanction the subject separately from their profile."
            action={decideReportAction}
            extra={{ target, kind: "report", decision: "resolved" }}
            fields={[{ name: "response", label: "Outcome shown to the reporter", type: "textarea", placeholder: "What you found and what you did" }]}
          />
          <ActionDialog
            label="Dismiss"
            title="Dismiss report"
            description="No rule was broken. The reporter still sees your note."
            action={decideReportAction}
            extra={{ target, kind: "report", decision: "dismissed" }}
            variant="secondary"
            fields={[{ name: "response", label: "Outcome shown to the reporter", type: "textarea", placeholder: "Why no action was taken" }]}
          />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">This case is closed. Appeals appear below when the reporter disagrees.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {assignedTo ? `Assigned to ${assignedTo === selfId ? "you" : `${assignedTo.slice(0, 8)}…`}` : "Unassigned"}
      </p>
    </div>
  );
}

export function AppealDecision({ appealId }: { appealId: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <ActionDialog
        label="Uphold"
        title="Uphold appeal"
        description="The original decision stands. The appellant is told why."
        action={decideReportAction}
        extra={{ target: appealId, kind: "appeal", decision: "upheld" }}
        fields={[{ name: "response", label: "Outcome shown to the appellant", type: "textarea" }]}
      />
      <ActionDialog
        label="Reverse"
        title="Reverse appeal"
        description="The original decision is overturned. Restore any content that was removed."
        action={decideReportAction}
        extra={{ target: appealId, kind: "appeal", decision: "reversed" }}
        variant="secondary"
        fields={[{ name: "response", label: "Outcome shown to the appellant", type: "textarea" }]}
      />
    </div>
  );
}
