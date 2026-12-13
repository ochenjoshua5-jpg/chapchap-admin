"use client";

import { ActionDialog } from "@/components/moderation/action-dialog";
import { profileAction } from "@/lib/actions/moderation";
import { can } from "@/lib/auth/policy";
import type { Role } from "@/components/moderation/types";

/**
 * The buttons a role is allowed to *offer*. Each one still hits a server action
 * that re-checks permission and a database RPC that authorizes again, so hiding
 * a button is convenience, never the security boundary.
 */
export function UserCommands({ target, role, state, defaultUntil }: { target: string; role: Role; state: { banned: boolean; blocked: boolean; warned: boolean; suspended: boolean; deleted: boolean }; defaultUntil: string }) {
  const global = can(role, "users.override");
  return (
    <div className="flex flex-wrap gap-2">
      {!state.warned && (
        <ActionDialog label="Warn" title="Warn account" description="Adds a warning flag. The account keeps access." action={profileAction} extra={{ target, op: "warn" }} />
      )}
      {state.warned && (
        <ActionDialog label="Clear warning" title="Clear warning" description="Removes the warning flag." action={profileAction} extra={{ target, op: "clear_warning" }} />
      )}
      {!state.suspended && (
        <ActionDialog
          label="Suspend"
          title="Suspend account"
          description={global ? "Blocks writes until the chosen time. Reads still work." : "Blocks writes for up to 24 hours."}
          action={profileAction}
          extra={{ target, op: "suspend" }}
          fields={[{ name: "until", label: "Suspend until (local time)", type: "datetime-local", defaultValue: defaultUntil }]}
        />
      )}
      {state.suspended && (
        <ActionDialog label="Lift suspension" title="Lift suspension" description="Restores write access immediately." action={profileAction} extra={{ target, op: "unsuspend" }} />
      )}
      {!state.banned && global && (
        <ActionDialog label="Ban" title="Ban account" description="Blocks all reads and writes. Posts disappear from the mobile app." action={profileAction} variant="destructive" confirmText="Ban this account? Their posts disappear from every school in the network." extra={{ target, op: "ban" }} />
      )}
      {state.banned && global && (
        <ActionDialog label="Unban" title="Unban account" description="Restores read and write access." action={profileAction} extra={{ target, op: "unban" }} />
      )}
      {!state.blocked && (
        <ActionDialog label="Block posting" title="Block posting" description="Keeps reads, blocks every write. Lighter than a ban." action={profileAction} extra={{ target, op: "block" }} />
      )}
      {state.blocked && (
        <ActionDialog label="Allow posting" title="Allow posting" description="Restores write access." action={profileAction} extra={{ target, op: "unblock" }} />
      )}
      {!state.deleted && global && (
        <ActionDialog label="Soft-delete" title="Delete account" description="Hides the account and its content. Reversible; nothing is purged." action={profileAction} variant="destructive" confirmText="Soft-delete this account?" extra={{ target, op: "delete" }} />
      )}
      {state.deleted && global && (
        <ActionDialog label="Restore account" title="Restore account" description="Brings the account and its visible content back." action={profileAction} extra={{ target, op: "restore" }} />
      )}
    </div>
  );
}
