import type { Metadata } from "next";

import { Pager } from "@/components/moderation/pager";
import { CommandForm } from "@/components/platform/command-form";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody, PageHeaderActions } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { announcementAction, announcementWithdrawAction } from "@/lib/actions/platform";
import { permissionPage } from "@/lib/auth/page";
import { platform } from "@/lib/data/platform";
import { listSchools } from "@/lib/data/schools";
import { formatDate, truncate } from "@/lib/format";

export const metadata: Metadata = { title: "Announcements" };
export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined);

export default async function AnnouncementsPage({ searchParams }: { searchParams: Search }) {
  const [{ session, claims }, params, schools] = await Promise.all([permissionPage("announcements.publish"), searchParams, listSchools()]);
  const state = one(params.state) ?? "live";
  const result = await platform.announcements(claims, { state, cursor: one(params.cursor) });

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Announcements" description="Platform and school notices, published on the record" />
      <PageBody>
        <Alert variant="info">
          <div>
            <AlertTitle>Delivered by the database, not the console</AlertTitle>
            <AlertDescription className="mt-1">
              A published notice is visible to the mobile app of every student in scope (or the whole network when no school is chosen). Withdrawing one is a
              reversible, audited change — nothing is deleted.
            </AlertDescription>
          </div>
        </Alert>

        <PageHeaderActions>
          <CommandForm
            label="New announcement"
            title="Publish announcement"
            description="Choose a single school or leave it network-wide. The notice appears immediately in the mobile app."
            action={announcementAction}
            selects={[
              {
                name: "school",
                label: "Audience",
                defaultValue: "",
                options: [{ value: "", label: "Every school (network-wide)" }, ...schools.map((school) => ({ value: school.id, label: school.name }))],
              },
            ]}
            inputs={[
              { name: "title", label: "Title (optional)", required: false, placeholder: "Scheduled maintenance on Saturday" },
              { name: "body", label: "Notice", type: "textarea", placeholder: "What students need to know" },
            ]}
          />
        </PageHeaderActions>

        <div className="flex flex-wrap gap-2 text-sm">
          {[
            ["live", "Live"],
            ["withdrawn", "Withdrawn"],
            ["all", "All"],
          ].map(([value, label]) => (
            <a
              key={value}
              href={`/admin/announcements?state=${value}`}
              aria-current={state === value ? "page" : undefined}
              className={`rounded-md border px-2.5 py-1 ${state === value ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}
            >
              {label}
            </a>
          ))}
        </div>

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only admins can publish announcements." : "Announcements could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>Audience</TH>
                    <TH>Title</TH>
                    <TH>Notice</TH>
                    <TH>Kind</TH>
                    <TH>State</TH>
                    <TH>Published</TH>
                    <TH>Actions</TH>
                  </TR>
                </THead>
                <TBody>
                  {result.data.items.length === 0 && <EmptyRow colSpan={7}>No announcements match this filter.</EmptyRow>}
                  {result.data.items.map((item) => (
                    <TR key={item.id}>
                      <TD className="whitespace-nowrap text-sm">{item.school_name ?? <Badge variant="accent">Network</Badge>}</TD>
                      <TD className="max-w-[16rem] text-sm">{item.title || <span className="text-muted-foreground">—</span>}</TD>
                      <TD className="max-w-sm text-sm text-muted-foreground">{truncate(item.body, 120)}</TD>
                      <TD>
                        <Badge variant={item.kind === "safety" ? "destructive" : item.kind === "maintenance" ? "warning" : "outline"}>{item.kind}</Badge>
                      </TD>
                      <TD>{item.deleted_at ? <Badge variant="outline">Withdrawn</Badge> : <Badge variant="success">Live</Badge>}</TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(item.created_at)}</TD>
                      <TD>
                        {!item.deleted_at && (
                          <CommandForm
                            label="Withdraw"
                            title="Withdraw announcement"
                            description="Removes the notice from every mobile session. The text is retained for the record."
                            action={announcementWithdrawAction}
                            variant="destructive"
                            extra={{ target: item.id }}
                          />
                        )}
                      </TD>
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
