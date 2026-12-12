import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EditProfileForm } from "@/components/moderation/edit-profile-form";
import { EnforcementProbe } from "@/components/moderation/enforcement-probe";
import { UserStateBadges } from "@/components/moderation/status";
import { UserCommands } from "@/components/moderation/user-commands";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageBody, Stat } from "@/components/ui/page";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";
import { formatDate, futureLocalInput, truncate } from "@/lib/format";

export const metadata: Metadata = { title: "User" };
export const dynamic = "force-dynamic";

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, claims } = await pageContext();
  const result = await data.user(claims, id);
  if (result.error === "forbidden" || result.error === "invalid") notFound();
  if (result.error) {
    return (
      <>
        <Topbar identity={session.identity} email={session.email} title="User" description="Account detail" />
        <PageBody>
          <Alert variant="destructive">
            <AlertDescription className="text-foreground">The account could not be loaded. Try again.</AlertDescription>
          </Alert>
        </PageBody>
      </>
    );
  }

  const { profile, staff, counts, recent_posts, recent_reports, audit } = result.data;
  const suspended = Boolean(profile.suspended_until && new Date(profile.suspended_until) > new Date());

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title={`@${profile.handle}`} description={profile.school_name} />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/users">
              <ArrowLeft aria-hidden /> All users
            </Link>
          </Button>
          <UserStateBadges user={profile} />
          {staff && (
            <Badge variant="accent">
              Staff: {staff.role}
              {staff.active ? "" : " (inactive)"}
            </Badge>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{profile.display_name || "No display name"}</CardTitle>
            <CardDescription>
              Joined {formatDate(profile.created_at)} · {profile.verified ? "verified" : "not verified"}
              {profile.suspended_until ? ` · suspended until ${formatDate(profile.suspended_until)}` : ""}
              {profile.deleted_at ? ` · deleted ${formatDate(profile.deleted_at)}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Visible posts" value={counts.posts} />
              <Stat label="Hidden / deleted" value={counts.hidden} />
              <Stat label="Reports against" value={counts.reports_against} />
              <Stat label="Reports made" value={counts.reports_made} />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Available actions</p>
              <UserCommands
                target={profile.id}
                role={session.identity.role}
                state={{ banned: profile.banned, blocked: profile.blocked, warned: profile.warned, suspended, deleted: Boolean(profile.deleted_at) }}
                defaultUntil={futureLocalInput(24)}
              />
              <p className="text-xs text-muted-foreground">Every action requires a reason and is written to the append-only audit log.</p>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Profile</CardTitle>
              <CardDescription>Edit what other students see. Logged as profile.edit.</CardDescription>
            </CardHeader>
            <CardContent>
              <EditProfileForm target={profile.id} displayName={profile.display_name} description={profile.description ?? ""} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent activity</CardTitle>
              <CardDescription>Newest first, bounded to ten rows.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-0">
              <div className="px-4">
                <p className="py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Posts</p>
                {recent_posts.length === 0 ? (
                  <p className="pb-2 text-sm text-muted-foreground">No posts.</p>
                ) : (
                  <Table>
                    <THead>
                      <TR>
                        <TH>Post</TH>
                        <TH>When</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {recent_posts.map((post) => (
                        <TR key={post.id}>
                          <TD>
                            <Link href={`/admin/posts/${post.id}`} className="hover:underline">
                              {truncate(post.body, 70)}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {post.deleted_at ? "deleted" : post.hidden_at ? "hidden" : post.root_id ? "comment" : "post"}
                              {post.featured ? " · featured" : ""}
                            </p>
                          </TD>
                          <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(post.created_at)}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                )}
              </div>
              <div className="border-t border-border px-4">
                <p className="py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Reports</p>
                {recent_reports.length === 0 ? (
                  <p className="pb-2 text-sm text-muted-foreground">No reports.</p>
                ) : (
                  <ul className="space-y-2 pb-3 text-sm">
                    {recent_reports.map((report) => (
                      <li key={report.id} className="flex items-center justify-between gap-2">
                        <Link href={`/admin/reports/${report.id}`} className="hover:underline">
                          {truncate(report.reason, 60)}
                        </Link>
                        <Badge variant={report.status === "open" ? "warning" : "outline"}>{report.status}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Moderation history</CardTitle>
            <CardDescription>The last ten actions taken against this account.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {audit.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted-foreground">No moderation actions recorded.</p>
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Action</TH>
                    <TH>Reason</TH>
                    <TH>By</TH>
                    <TH>When</TH>
                  </TR>
                </THead>
                <TBody>
                  {audit.map((entry) => (
                    <TR key={entry.id}>
                      <TD className="whitespace-nowrap font-medium">{entry.action}</TD>
                      <TD className="max-w-md text-sm text-muted-foreground">{entry.reason}</TD>
                      <TD className="font-mono text-xs text-muted-foreground">{entry.actor_id.slice(0, 8)}…</TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(entry.occurred_at)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Prove enforcement</CardTitle>
            <CardDescription>
              Sanctions are enforced by row-level security and write guards in Postgres, so the mobile app obeys them without an update. Paste a live student token
              to replay three app requests against the mobile API; the outcome is audited as enforcement.probe.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EnforcementProbe target={profile.id} />
          </CardContent>
        </Card>

        <Alert variant="info">
          <div>
            <AlertTitle>The command centre never holds a service-role key</AlertTitle>
            <AlertDescription className="mt-1">
              Every read and command above runs as your own staff identity through the gateway role, and Postgres re-authorizes each one. A UI bug cannot widen
              your access.
            </AlertDescription>
          </div>
        </Alert>
      </PageBody>
    </>
  );
}
