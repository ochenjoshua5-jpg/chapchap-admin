"use client";

import { ActionDialog } from "@/components/moderation/action-dialog";
import { postAction } from "@/lib/actions/moderation";
import { can } from "@/lib/auth/policy";
import type { Role } from "@/components/moderation/types";

export function PostCommands({ target, role, state }: { target: string; role: Role; state: { hidden: boolean; deleted: boolean; featured: boolean } }) {
  const global = can(role, "posts.delete");
  const mayFeature = can(role, "posts.feature");
  return (
    <div className="flex flex-wrap gap-2">
      {!state.hidden && !state.deleted && (
        <ActionDialog label="Hide" title="Hide post" description="Removes the post from feeds and profiles. Reversible." action={postAction} variant="secondary" extra={{ target, op: "hide" }} />
      )}
      {state.hidden && (
        <ActionDialog label="Unhide" title="Unhide post" description="Puts the post back in the feed." action={postAction} variant="secondary" extra={{ target, op: "unhide" }} />
      )}
      {mayFeature && !state.featured && !state.deleted && (
        <ActionDialog label="Feature" title="Feature post" description="Highlights the post in the app." action={postAction} extra={{ target, op: "feature" }} />
      )}
      {mayFeature && state.featured && (
        <ActionDialog label="Unfeature" title="Unfeature post" description="Removes the highlight." action={postAction} extra={{ target, op: "unfeature" }} />
      )}
      {global && !state.deleted && (
        <ActionDialog label="Soft-delete" title="Delete post" description="Hides the post and its replies. Recoverable." action={postAction} variant="destructive" confirmText="Delete this post for everyone?" extra={{ target, op: "delete" }} />
      )}
      {global && state.deleted && (
        <ActionDialog label="Restore" title="Restore post" description="Brings the post back." action={postAction} extra={{ target, op: "restore" }} />
      )}
    </div>
  );
}
