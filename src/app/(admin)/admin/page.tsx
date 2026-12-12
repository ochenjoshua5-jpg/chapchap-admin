import { ShieldCheck, Users } from "lucide-react";
import type { Metadata } from "next";

import { Topbar } from "@/components/shell/topbar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireStaffPage } from "@/lib/auth/staff";
import { can, ROLE_LABELS } from "@/lib/auth/policy";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const session = await requireStaffPage();
  const { identity, email } = session;

  return (
    <>
      <Topbar identity={identity} email={email} title="Dashboard" description="Foundation status for the command centre" />
      <main id="main" className="flex-1 space-y-5 p-4 sm:p-6">
        <Card>
          <CardHeader>
            <CardTitle>Your access</CardTitle>
            <CardDescription>Confirmed by the database on this request.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Role</p>
              <p className="flex items-center gap-2 text-sm font-medium">
                <ShieldCheck aria-hidden className="size-4 text-primary" />
                {ROLE_LABELS[identity.role]}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Scope</p>
              <p className="flex items-center gap-2 text-sm">
                <Users aria-hidden className="size-4 text-primary" />
                {identity.role === "moderator" ? `${identity.schools.length} assigned school(s)` : "All schools in the network"}
                <span className="text-muted-foreground">{identity.role === "moderator" ? "" : "· global scope"}</span>
              </p>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Capabilities granted to this role</p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["users.warn", "Warn"],
                    ["users.suspend", "Suspend"],
                    ["users.ban", "Ban"],
                    ["posts.moderate", "Moderate posts"],
                    ["reports.decide", "Decide reports"],
                    ["announcements.publish", "Announcements"],
                    ["maintenance.manage", "Maintenance"],
                    ["dm.read", "Read DMs"],
                    ["staff.manage", "Manage staff"],
                  ] as const
                )
                  .filter(([permission]) => can(identity.role, permission))
                  .map(([permission, label]) => (
                    <Badge key={permission} variant="success">
                      {label}
                    </Badge>
                  ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-3">
          {[
            ["Database", "RLS, moderation state and audited RPCs are implemented in the proposed migrations (018–022).", "Awaiting staging apply"],
            ["Moderation", "Users, posts, media, reports, appeals and audited message oversight with a reason gate.", "Implemented"],
            ["Platform", "Schools and join codes, announcements, versioned guidelines, staff access, settings, analytics and the hash-chained audit log.", "Implemented"],
          ].map(([title, body, status]) => (
            <Card key={title}>
              <CardHeader>
                <CardTitle>{title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-muted-foreground">
                <p>{body}</p>
                <Badge variant="outline">{status}</Badge>
              </CardContent>
            </Card>
          ))}
        </div>

        <p className="text-xs text-muted-foreground">
          Signed in as {email ?? identity.userId}. Access is re-checked by Postgres for every action; the console never holds a service-role key.
        </p>
      </main>
    </>
  );
}
