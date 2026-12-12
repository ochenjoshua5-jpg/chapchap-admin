import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AppealDecision, ReportCommands } from "@/components/moderation/report-commands";
import { ContentState, ReportState, UserStateBadges } from "@/components/moderation/status";
import { UserCommands } from "@/components/moderation/user-commands";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { pageContext } from "@/lib/auth/page";
import { data, type UserRow } from "@/lib/data/moderation";
import { formatDate, futureLocalInput } from "@/lib/format";

export const metadata: Metadata = { title: "Report" };
export const dynamic = "force-dynamic";

function Party({ user }: { user: UserRow | null }) {
  if (!user) return <p className="text-sm text-muted-foreground">Account unavailable.</p>;
  return (
    <div className="space-y-1 text-sm">
      <Link href={`/admin/users/${user.id}`} className="font-medium text-primary hover:underline">
        @{user.handle}
      </Link>
      <p className="text-xs text-muted-foreground">{user.display_name || "No display name"}</p>
      <UserStateBadges user={user} />
    </div>
  );
}

export default async function ReportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, claims } = await pageContext();
  const result = await data.report(claims, id);
  if (result.error === "forbidden" || result.error === "invalid") notFound();
  if (result.error) {
    return (
      <>
        <Topbar identity={session.identity} email={session.email} title="Report" description="Case detail" />
        <PageBody>
          <Alert variant="destructive">
            <AlertDescription className="text-foreground">The report could not be loaded.</AlertDescription>
          </Alert>
        </PageBody>
      </>
    );
  }
  const { report, review, reporter, subject, post, context, target_audit, appeals } = result.data;

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Report" description={`Filed ${formatDate(report.created_at)}`} />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/reports">
              <ArrowLeft aria-hidden /> Queue
            </Link>
          </Button>
          <ReportState status={report.status} />
          {review?.assigned_to && <Badge variant="accent">assigned</Badge>}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{report.reason}</CardTitle>
            <CardDescription>
              Decision: {report.status}
              {report.resolution ? ` — “${report.resolution}”` : ""}
              {review?.moderation_notes ? ` · notes: ${review.moderation_notes}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ReportCommands target={report.id} status={report.status} selfId={session.identity.userId} assignedTo={review?.assigned_to ?? null} />
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Reported post</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {post ? (
                <>
                  <ContentState hidden_at={post.hidden_at} deleted_at={post.deleted_at} featured={false} />
                  <blockquote className="whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-3 text-sm">{post.body || "(media only)"}</blockquote>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/admin/posts/${post.id}`}>Open post</Link>
                  </Button>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">This report is about an account, not a post.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Reporter</CardTitle>
            </CardHeader>
            <CardContent>
              <Party user={reporter} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Subject</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Party user={subject} />
              {subject && (
                <div className="border-t border-border pt-2">
                  <UserCommands
                    target={subject.id}
                    role={session.identity.role}
                    state={{
                      banned: subject.banned,
                      blocked: subject.blocked,
                      warned: subject.warned,
                      suspended: Boolean(subject.suspended_until && new Date(subject.suspended_until) > new Date()),
                      deleted: Boolean(subject.deleted_at),
                    }}
                    defaultUntil={futureLocalInput(24)}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Thread context</CardTitle>
            <CardDescription>The surrounding conversation, so a decision is not made on one line.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {context.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted-foreground">No surrounding thread.</p>
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Author</TH>
                    <TH>Content</TH>
                    <TH>State</TH>
                    <TH>When</TH>
                  </TR>
                </THead>
                <TBody>
                  {context.map((row) => (
                    <TR key={row.id} className={row.id === report.post_id ? "bg-muted/60" : undefined}>
                      <TD className="whitespace-nowrap font-mono text-xs text-muted-foreground">{row.author_id.slice(0, 8)}…</TD>
                      <TD className="text-sm">{row.body || "(media only)"}</TD>
                      <TD>
                        <ContentState hidden_at={row.hidden_at} deleted_at={row.deleted_at} featured={false} />
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(row.created_at)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Appeals</CardTitle>
              <CardDescription>Each appeal is decided on its own; upholding keeps the sanction.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {appeals.length === 0 ? (
                <p className="text-sm text-muted-foreground">No appeals.</p>
              ) : (
                appeals.map((appeal) => (
                  <div key={appeal.id} className="space-y-2 rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">{formatDate(appeal.created_at)}</p>
                      <Badge variant={appeal.status === "pending" ? "warning" : "outline"}>{appeal.status}</Badge>
                    </div>
                    <p className="whitespace-pre-wrap text-sm">{appeal.body}</p>
                    {appeal.resolution && <p className="text-xs text-muted-foreground">Decision: {appeal.resolution}</p>}
                    {appeal.status === "pending" && <AppealDecision appealId={appeal.id} />}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Prior actions on this case</CardTitle>
              <CardDescription>Pulled from the audit log for the subject and the post.</CardDescription>
            </CardHeader>
            <CardContent>
              {target_audit.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {target_audit.map((entry, index) => (
                    <li key={`${entry.action}-${index}`}>
                      <span className="font-medium">{entry.action}</span> · {entry.reason}
                      <span className="block text-xs text-muted-foreground">
                        {formatDate(entry.occurred_at)} · {entry.actor_id.slice(0, 8)}…
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </PageBody>
    </>
  );
}
