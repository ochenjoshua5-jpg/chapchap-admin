import type { Metadata } from "next";
import Link from "next/link";

import { FilterBar } from "@/components/moderation/filters";
import { Pager } from "@/components/moderation/pager";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";
import { listSchools } from "@/lib/data/schools";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Message oversight" };
export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined);

export default async function ConversationsPage({ searchParams }: { searchParams: Search }) {
  const [{ session, claims }, params, schools] = await Promise.all([pageContext(), searchParams, listSchools()]);
  // Listing conversations discloses who is talking to whom, so it is a private read
  // in the same sense as the messages themselves and is logged by the database.
  const result = await data.conversations(claims, { q: one(params.q), school: one(params.school), cursor: one(params.cursor) });

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Message oversight" description="Private conversations, by exception, on the record" />
      <PageBody>
        <Alert variant="warning">
          <div>
            <AlertTitle>Access is logged</AlertTitle>
            <AlertDescription className="mt-1">
              Opening a conversation requires a written reason and is recorded in the audit log with your identity, before the messages are returned. Only admins
              and super admins hold the <code>dm.read</code> permission.
            </AlertDescription>
          </div>
        </Alert>

        <FilterBar searchPlaceholder="Handle of either participant" showSchool={session.identity.role !== "moderator"} schools={schools} />

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only admins and super admins can review private messages." : "Conversations could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>Participants</TH>
                    <TH>School</TH>
                    <TH>Messages</TH>
                    <TH>Moderated</TH>
                    <TH>Flagged senders</TH>
                    <TH>Last activity</TH>
                  </TR>
                </THead>
                <TBody>
                  {result.data.items.length === 0 && <EmptyRow colSpan={6}>No conversations match this filter.</EmptyRow>}
                  {result.data.items.map((convo) => (
                    <TR key={convo.id}>
                      <TD className="text-sm">
                        <Link href={`/admin/messages/${convo.id}`} className="font-medium text-primary hover:underline">
                          @{convo.handle_a} ↔ @{convo.handle_b}
                        </Link>
                      </TD>
                      <TD className="text-sm text-muted-foreground">{convo.school_name}</TD>
                      <TD className="tabular-nums">{convo.message_count}</TD>
                      <TD className="tabular-nums">{convo.hidden_count}</TD>
                      <TD>{convo.flagged_senders > 0 ? <Badge variant="warning">{convo.flagged_senders}</Badge> : <span className="text-muted-foreground">0</span>}</TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(convo.updated_at)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              <div className="px-3 pb-3">
                <Pager next={result.data.next} count={result.data.items.length} pageSize={result.data.page_size} />
              </div>
            </CardContent>
          </Card>
        )}
      </PageBody>
    </>
  );
}
