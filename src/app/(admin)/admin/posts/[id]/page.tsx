import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PostCommands } from "@/components/moderation/content-commands";
import { ContentState } from "@/components/moderation/status";
import { MediaCard } from "@/components/moderation/media-card";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Post" };
export const dynamic = "force-dynamic";

export default async function PostDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, claims } = await pageContext();
  const result = await data.post(claims, id);
  if (result.error === "forbidden" || result.error === "invalid") notFound();
  if (result.error) {
    return (
      <>
        <Topbar identity={session.identity} email={session.email} title="Post" description="Content detail" />
        <PageBody>
          <Alert variant="destructive">
            <AlertDescription className="text-foreground">The post could not be loaded.</AlertDescription>
          </Alert>
        </PageBody>
      </>
    );
  }
  const { post, author, thread, reports, media, audit } = result.data;

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Post detail" description={post.root_id ? "Comment in a thread" : "Root post"} />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/posts">
              <ArrowLeft aria-hidden /> All posts
            </Link>
          </Button>
          <ContentState hidden_at={post.hidden_at} deleted_at={post.deleted_at} featured={post.featured} />
        </div>

        <Card>
          <CardHeader>
            <CardDescription>
              {author ? (
                <>
                  by{" "}
                  <Link href={`/admin/users/${author.id}`} className="text-primary hover:underline">
                    @{author.handle}
                  </Link>{" "}
                  · {author.school_name}
                </>
              ) : (
                "author unavailable"
              )}{" "}
              · {formatDate(post.created_at)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <blockquote className="whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-3 text-sm">{post.body || "(no text)"}</blockquote>
            <PostCommands target={post.id} role={session.identity.role} state={{ hidden: Boolean(post.hidden_at), deleted: Boolean(post.deleted_at), featured: post.featured }} />
            <p className="text-xs text-muted-foreground">Every action requires a reason and is audited.</p>
          </CardContent>
        </Card>

        {media.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Attached media</CardTitle>
              <CardDescription>Signed URLs, 60 seconds. Objects stay private.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {media.map((blob) => (
                <MediaCard key={blob.id} blob={blob} role={session.identity.role} />
              ))}
            </CardContent>
          </Card>
        )}

        {thread.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Thread context</CardTitle>
              <CardDescription>Up to twenty surrounding posts, in order.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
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
                  {thread.map((row) => (
                    <TR key={row.id}>
                      <TD className="whitespace-nowrap text-sm">
                        <Link href={`/admin/posts/${row.id}`} className="hover:underline">
                          @{row.handle ?? row.author_id.slice(0, 8)}
                        </Link>
                      </TD>
                      <TD className="text-sm">{row.body}</TD>
                      <TD>
                        <ContentState hidden_at={row.hidden_at} deleted_at={row.deleted_at} featured={false} />
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(row.created_at)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Reports on this post</CardTitle>
              <CardDescription>Open a report to act on the whole case.</CardDescription>
            </CardHeader>
            <CardContent>
              {reports.length === 0 ? (
                <p className="text-sm text-muted-foreground">No reports.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {reports.map((report) => (
                    <li key={report.id} className="flex items-center justify-between gap-2">
                      <Link href={`/admin/reports/${report.id}`} className="hover:underline">
                        {report.reason}
                      </Link>
                      <Badge variant={report.status === "open" ? "warning" : "outline"}>{report.status}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Audit trail</CardTitle>
              <CardDescription>Actions taken on this post.</CardDescription>
            </CardHeader>
            <CardContent>
              {audit.length === 0 ? (
                <p className="text-sm text-muted-foreground">No actions yet.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {audit.map((entry, index) => (
                    <li key={`${entry.action}-${index}`}>
                      <span className="font-medium">{entry.action}</span> · {entry.reason}
                      <span className="block text-xs text-muted-foreground">{formatDate(entry.occurred_at)}</span>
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
