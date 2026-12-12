import type { Metadata } from "next";

import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Oversight audit" };
export const dynamic = "force-dynamic";

export default async function OversightAuditPage() {
  const { session, claims } = await pageContext();
  const result = await data.oversightAudit(claims);

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Oversight audit" description="Who read which private conversation, and why" />
      <PageBody>
        <Alert variant="info">
          <div>
            <AlertTitle>Reading this page is itself logged</AlertTitle>
            <AlertDescription className="mt-1">
              The log covers every private read and every moderation action on private messages. Reviewing it writes its own audit entry, so oversight is peer-reviewable.
            </AlertDescription>
          </div>
        </Alert>

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only admins and super admins can review private-message access." : "The audit log could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>Action</TH>
                    <TH>Who</TH>
                    <TH>Role</TH>
                    <TH>Conversation</TH>
                    <TH>Reason</TH>
                    <TH>When</TH>
                  </TR>
                </THead>
                <TBody>
                  {result.data.length === 0 && <EmptyRow colSpan={6}>No private-message access recorded yet.</EmptyRow>}
                  {result.data.map((entry) => (
                    <TR key={entry.id}>
                      <TD className="whitespace-nowrap font-medium">{entry.action}</TD>
                      <TD className="font-mono text-xs text-muted-foreground">{entry.actor_id.slice(0, 8)}…</TD>
                      <TD>{entry.actor_role ? <Badge variant="outline">{entry.actor_role}</Badge> : <span className="text-muted-foreground">—</span>}</TD>
                      <TD className="font-mono text-xs text-muted-foreground">{entry.target_id.slice(0, 8)}…</TD>
                      <TD className="max-w-md text-sm text-muted-foreground">{entry.reason}</TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(entry.occurred_at)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </PageBody>
    </>
  );
}
