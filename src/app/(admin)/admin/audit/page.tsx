import type { Metadata } from "next";

import { Pager } from "@/components/moderation/pager";
import { AuditExport } from "@/components/platform/audit-export";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageBody } from "@/components/ui/page";
import { Select } from "@/components/ui/select";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { permissionPage } from "@/lib/auth/page";
import { platform } from "@/lib/data/platform";
import { formatDate, truncate } from "@/lib/format";

export const metadata: Metadata = { title: "Audit log" };
export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined);

export default async function AuditPage({ searchParams }: { searchParams: Search }) {
  const [{ session, claims }, params] = await Promise.all([permissionPage("audit.read"), searchParams]);
  const filters = {
    q: one(params.q),
    action: one(params.action),
    actor: one(params.actor),
    target: one(params.target),
    since: one(params.since),
    before: one(params.before),
    cursor: one(params.cursor),
  };
  const [result, facets] = await Promise.all([platform.audit(claims, filters), platform.auditFacets(claims)]);

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Audit log" description="Every privileged action, in order, chained by hash" />
      <PageBody>
        <Alert variant="warning">
          <div>
            <AlertTitle>Reading this log is itself logged</AlertTitle>
            <AlertDescription className="mt-1">
              Each page view writes an <code>audit.read</code> row; downloading a CSV writes <code>audit.export</code> with your stated reason. Rows are append-only
              and hash-chained, so a deletion or reordering is detectable.
            </AlertDescription>
          </div>
        </Alert>

        <form action="/admin/audit" role="search" className="grid gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-5">
          <Input name="q" placeholder="Reason or action text" defaultValue={filters.q ?? ""} aria-label="Search" />
          <Select name="action" defaultValue={filters.action ?? ""} aria-label="Action">
            <option value="">Action: any</option>
            {(facets.data?.actions ?? []).map((facet) => (
              <option key={facet.action} value={facet.action}>
                {facet.action} ({facet.n})
              </option>
            ))}
          </Select>
          <Select name="actor" defaultValue={filters.actor ?? ""} aria-label="Actor">
            <option value="">Actor: any</option>
            {(facets.data?.actors ?? []).map((actor) => (
              <option key={actor.id} value={actor.id}>
                @{actor.handle ?? actor.id.slice(0, 8)} {actor.role ? `(${actor.role})` : ""}
              </option>
            ))}
          </Select>
          <Input name="since" type="date" defaultValue={filters.since?.slice(0, 10) ?? ""} aria-label="Since" />
          <div className="flex items-center gap-2">
            <Button type="submit" variant="secondary" className="flex-1">
              Filter
            </Button>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <AuditExport filters={filters} />
          <p className="text-xs text-muted-foreground">
            {facets.data?.actions.length ?? 0} distinct verbs · {facets.data?.actors.length ?? 0} actors in the log
          </p>
        </div>

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only global staff (admin and super admin) can read the audit log." : "The audit log could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>When</TH>
                    <TH>Actor</TH>
                    <TH>Action</TH>
                    <TH>Target</TH>
                    <TH>Reason</TH>
                    <TH>Hash</TH>
                  </TR>
                </THead>
                <TBody>
                  {result.data.items.length === 0 && <EmptyRow colSpan={6}>No rows match this filter.</EmptyRow>}
                  {result.data.items.map((row) => (
                    <TR key={row.id}>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(row.occurred_at)}</TD>
                      <TD className="whitespace-nowrap text-sm">
                        @{row.actor_handle ?? row.actor_id.slice(0, 8)}
                        {row.actor_role && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            <Badge variant="outline">{row.actor_role}</Badge>
                          </span>
                        )}
                      </TD>
                      <TD>
                        <Badge variant={row.action === "audit.read" || row.action === "audit.export" ? "warning" : "accent"}>{row.action}</Badge>
                      </TD>
                      <TD className="whitespace-nowrap font-mono text-xs text-muted-foreground">{row.target_id.slice(0, 8)}…</TD>
                      <TD className="max-w-sm text-sm">{truncate(row.reason, 120)}</TD>
                      <TD className="whitespace-nowrap font-mono text-[0.68rem] text-muted-foreground" title={`prev: ${row.prev_hash ?? "genesis"}`}>
                        {(row.row_hash ?? "").slice(0, 12) || "—"}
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
