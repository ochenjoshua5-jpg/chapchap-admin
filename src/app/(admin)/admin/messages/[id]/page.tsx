import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { MessageRow } from "@/components/moderation/message-row";
import { ReasonGate } from "@/components/moderation/reason-gate";
import { UserStateBadges } from "@/components/moderation/status";
import { UserCommands } from "@/components/moderation/user-commands";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";
import { formatDate, futureLocalInput } from "@/lib/format";

export const metadata: Metadata = { title: "Conversation" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ConversationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { session, claims } = await pageContext();
  const why = typeof query.why === "string" ? query.why.trim() : "";
  const beforeRev = typeof query.before === "string" && /^\d+$/.test(query.before) ? Number(query.before) : undefined;
  const header = <Topbar identity={session.identity} email={session.email} title="Conversation" description="Private messages, read-only" />;

  if (!UUID.test(id)) notFound();

  // Nothing about a private conversation is read until a written reason exists:
  // the metadata and message RPCs both write audit rows before returning.
  if (why.length < 8) {
    return (
      <>
        {header}
        <PageBody>
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/messages">
                <ArrowLeft aria-hidden /> All conversations
              </Link>
            </Button>
          </div>
          <ReasonGate
            action={`/admin/messages/${id}`}
            title="State your reason before reading"
            description="A reason is required for every private-message read and is stored with the audit entry. The conversation is not fetched until you provide one."
            placeholder="e.g. report #1042 says this account is sharing another student's address"
          />
        </PageBody>
      </>
    );
  }

  const meta = await data.conversation(claims, id, why);
  if (meta.error === "forbidden" || meta.error === "invalid") notFound();
  if (meta.error) {
    return (
      <>
        {header}
        <PageBody>
          <Alert variant="destructive">
            <AlertDescription className="text-foreground">The conversation could not be loaded.</AlertDescription>
          </Alert>
        </PageBody>
      </>
    );
  }

  const messages = await data.messages(claims, id, why, beforeRev);
  const { conversation, participants } = meta.data;

  return (
    <>
      {header}
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/messages">
              <ArrowLeft aria-hidden /> All conversations
            </Link>
          </Button>
          <Badge variant="outline">rev {conversation.rev}</Badge>
          <Badge variant="outline">updated {formatDate(conversation.updated_at)}</Badge>
          <Button asChild size="sm" variant="secondary">
            <a href={`/admin/messages/${id}/export?why=${encodeURIComponent(why)}`}>Export evidence</a>
          </Button>
        </div>

        <Alert variant="warning">
          <div>
            <AlertTitle>Access is logged</AlertTitle>
            <AlertDescription className="mt-1">
              This read is recorded in the audit log with your identity and the reason “{why}”. Connecting participants are not told; the record is the control, and
              the oversight audit page shows it to every admin.
            </AlertDescription>
          </div>
        </Alert>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle>Messages</CardTitle>
              <CardDescription>Newest first, twenty-five at a time. Read-only: you may hide, delete or restore, never author.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {messages.error ? (
                <p className="text-sm text-muted-foreground">Messages could not be loaded.</p>
              ) : messages.data.length === 0 ? (
                <p className="text-sm text-muted-foreground">No messages.</p>
              ) : (
                <>
                  {messages.data.map((message) => (
                    <MessageRow key={message.id} message={message} participants={participants} />
                  ))}
                  {messages.data.length === 25 && (
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/admin/messages/${id}?why=${encodeURIComponent(why)}&before=${messages.data[messages.data.length - 1]!.rev}`}>Older messages</Link>
                    </Button>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <div className="space-y-4">
            {participants.map((participant) => (
              <Card key={participant.id}>
                <CardHeader>
                  <CardTitle className="text-base">
                    <Link href={`/admin/users/${participant.id}`} className="hover:underline">
                      @{participant.handle}
                    </Link>
                  </CardTitle>
                  <CardDescription>{participant.display_name || "No display name"}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <UserStateBadges user={participant} />
                  <UserCommands
                    target={participant.id}
                    role={session.identity.role}
                    state={{
                      banned: participant.banned,
                      blocked: participant.blocked,
                      warned: participant.warned,
                      suspended: Boolean(participant.suspended_until && new Date(participant.suspended_until) > new Date()),
                      deleted: Boolean(participant.deleted_at),
                    }}
                    defaultUntil={futureLocalInput(24)}
                  />
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </PageBody>
    </>
  );
}
