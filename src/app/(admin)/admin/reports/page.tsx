import type { Metadata } from "next";
import Link from "next/link";

import { FilterBar } from "@/components/moderation/filters";
import { Pager } from "@/components/moderation/pager";
import { ReportState } from "@/components/moderation/status";
import { Topbar } from "@/components/shell/topbar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";
import { listSchools } from "@/lib/data/schools";
import { formatDate, truncate } from "@/lib/format";

export const metadata: Metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined);

export default async function ReportsPage({ searchParams }: { searchParams: Search }) {
  const [{ session, claims }, params, schools] = await Promise.all([pageContext(), searchParams, listSchools()]);
  const result = await data.reports(claims, { q: one(params.q), school: one(params.school), state: one(params.state), assignee: one(params.assignee), cursor: one(params.cursor) });

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Reports" description="The student-report queue, oldest first is not assumed — newest first" />
      <PageBody>
        <FilterBar
          searchPlaceholder="Reason text"
          showSchool={session.identity.role !== "moderator"}
          schools={schools}
          selects={[
            {
              name: "state",
              label: "Status",
              options: [
                { value: "open", label: "Open" },
                { value: "under_review", label: "Under review" },
                { value: "resolved", label: "Resolved" },
                { value: "dismissed", label: "Dismissed" },
              ],
            },
            {
              name: "assignee",
              label: "Assignee",
              options: [
                { value: "me", label: "Assigned to me" },
                { value: "unassigned", label: "Unassigned" },
              ],
            },
          ]}
        />

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">Reports could not be loaded.</CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>Reason</TH>
                    <TH>Status</TH>
                    <TH>Reporter</TH>
                    <TH>Subject</TH>
                    <TH>Post</TH>
                    <TH>Appeals</TH>
                    <TH>Filed</TH>
                  </TR>
                </THead>
                <TBody>
                  {result.data.items.length === 0 && <EmptyRow colSpan={7}>No reports match these filters.</EmptyRow>}
                  {result.data.items.map((report) => (
                    <TR key={report.id}>
                      <TD className="max-w-sm">
                        <Link href={`/admin/reports/${report.id}`} className="hover:underline">
                          {truncate(report.reason, 80)}
                        </Link>
                      </TD>
                      <TD>
                        <ReportState status={report.status} />
                      </TD>
                      <TD className="whitespace-nowrap text-sm">
                        <Link href={`/admin/users/${report.reporter_id}`} className="hover:underline">
                          @{report.reporter_handle}
                        </Link>
                      </TD>
                      <TD className="whitespace-nowrap text-sm">
                        {report.subject_id ? (
                          <Link href={`/admin/users/${report.subject_id}`} className="hover:underline">
                            @{report.subject_handle}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TD>
                      <TD className="max-w-xs text-sm text-muted-foreground">
                        {report.post_id ? (
                          <Link href={`/admin/posts/${report.post_id}`} className="hover:underline">
                            {truncate(report.post_excerpt, 50) || "(media only)"}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </TD>
                      <TD>{report.appeals > 0 ? <Badge variant="accent">{report.appeals}</Badge> : <span className="text-muted-foreground">0</span>}</TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(report.created_at)}</TD>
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
