import { Badge } from "@/components/ui/badge";
import type { UserRow } from "@/lib/data/moderation";

export function UserStateBadges({ user }: { user: Pick<UserRow, "warned" | "suspended_until" | "banned" | "blocked" | "deleted_at"> }) {
  const suspended = user.suspended_until && new Date(user.suspended_until) > new Date();
  return (
    <span className="inline-flex flex-wrap gap-1">
      {user.deleted_at && <Badge variant="destructive">Deleted</Badge>}
      {user.banned && <Badge variant="destructive">Banned</Badge>}
      {suspended && <Badge variant="warning">Suspended</Badge>}
      {user.blocked && <Badge variant="warning">Blocked</Badge>}
      {user.warned && <Badge variant="outline">Warned</Badge>}
      {!user.deleted_at && !user.banned && !suspended && !user.blocked && <Badge variant="success">Active</Badge>}
    </span>
  );
}

export function ContentState({ hidden_at, deleted_at, featured }: { hidden_at: string | null; deleted_at: string | null; featured: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {deleted_at && <Badge variant="destructive">Deleted</Badge>}
      {hidden_at && <Badge variant="warning">Hidden</Badge>}
      {featured && <Badge variant="accent">Featured</Badge>}
      {!hidden_at && !deleted_at && <Badge variant="success">Visible</Badge>}
    </span>
  );
}

export function ReportState({ status }: { status: string }) {
  const variant = status === "open" ? "warning" : status === "under_review" ? "accent" : status === "resolved" ? "success" : "outline";
  return <Badge variant={variant}>{status.replace("_", " ")}</Badge>;
}
