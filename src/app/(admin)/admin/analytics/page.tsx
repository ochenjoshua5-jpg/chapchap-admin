import type { Metadata } from "next";

import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageBody, Stat } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { permissionPage } from "@/lib/auth/page";
import { platform } from "@/lib/data/platform";
import { listSchools } from "@/lib/data/schools";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Analytics" };
export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined);
const WINDOWS = [7, 30, 90, 365];

export default async function AnalyticsPage({ searchParams }: { searchParams: Search }) {
  const [{ session, claims }, params, schools] = await Promise.all([permissionPage("analytics.view"), searchParams, listSchools()]);
  const days = Number(one(params.days) ?? 30);
  const school = one(params.school);
  // A moderator has no network-wide view; the database refuses the call unless a
  // school in their scope is named. They pick from their own schools only, and the
  // scope is validated here so a hand-edited `?school=` cannot reach another campus.
  const assigned = session.identity.role === "moderator" ? session.identity.schools : [];
  const requested = school && (assigned.length === 0 || assigned.includes(school)) ? school : undefined;
  const scope = requested ?? (assigned[0] ?? "");
  const result = await platform.analytics(claims, { days, school: scope || undefined });
  // Secondary panels: a moderator is refused network settings by design, so the
  // figure is simply absent instead of turning the page into an error.
  const settings = await platform.settingsOrEmpty(claims);

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Analytics" description="Counts computed from the source tables on each request" />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {WINDOWS.map((window) => (
            <a
              key={window}
              href={`?days=${window}${scope ? `&school=${encodeURIComponent(scope)}` : ""}`}
              aria-current={days === window ? "page" : undefined}
              className={`rounded-md border px-2.5 py-1 ${days === window ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}
            >
              {window} days
            </a>
          ))}
          <form className="ml-auto flex items-center gap-2" action="/admin/analytics">
            <input type="hidden" name="days" value={days} />
            <select name="school" defaultValue={scope} className="h-9 rounded-md border border-input bg-card px-2 text-sm" aria-label="School">
              {assigned.length === 0 && <option value="">All schools</option>}
              {(assigned.length > 0 ? schools.filter((option) => assigned.includes(option.id)) : (result.data?.schools ?? schools)).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
            <button type="submit" className="h-9 rounded-md border border-input bg-card px-3 text-sm hover:bg-muted">
              Apply
            </button>
          </form>
        </div>

        {session.identity.role === "moderator" && (
          <Alert variant="info">
            <div>
              <AlertTitle>Scoped view</AlertTitle>
              <AlertDescription className="mt-1">
                You see the {session.identity.schools.length === 1 ? "one school" : `${session.identity.schools.length} schools`} assigned to you. Network-wide
                figures are refused by the database, not hidden by this page.
              </AlertDescription>
            </div>
          </Alert>
        )}

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Choose one of your assigned schools to see analytics." : "Analytics could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Posts" value={result.data.totals.posts} hint="Visible root posts" />
              <Stat label="Comments" value={result.data.totals.comments} hint="Visible replies" />
              <Stat label="Registrations" value={result.data.totals.registrations} hint={`${result.data.totals.registrations_in_window} in the window`} />
              <Stat label="Active accounts" value={result.data.totals.active_accounts} hint="Not banned or deleted" />
              <Stat label="Genuine likes" value={result.data.likes.genuine} hint={`of ${result.data.likes.total} total`} />
              <Stat label="Follows" value={result.data.totals.follows} />
              <Stat label="Reposts" value={result.data.totals.reposts} hint="On visible posts" />
              <Stat label="Weekly / monthly active" value={`${result.data.wau} / ${result.data.mau}`} hint="Distinct actors" />
              {settings.data && <Stat label="Active staff" value={settings.data.admin_count} hint="Console accounts (all schools)" />}
              {settings.data && <Stat label="Active schools" value={settings.data.school_count} hint={`Guidelines v${settings.data.guidelines_version ?? "draft"}`} />}
            </div>

            <Alert variant="info">
              <div>
                <AlertTitle>What these numbers are not</AlertTitle>
                <AlertDescription className="mt-1">
                  No estimates, no extrapolation and no cached rollups: every figure is a <code>count(*)</code> over the base tables at the moment you loaded this
                  page ({formatDate(result.data.generated_at)}). Likes by an author on their own post are excluded from &quot;genuine&quot;. The window is clamped
                  to 1–{365} days.
                </AlertDescription>
              </div>
            </Alert>

            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Per school</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <THead>
                      <TR>
                        <TH>School</TH>
                        <TH>Students</TH>
                        <TH>Active</TH>
                        <TH>Posts</TH>
                        <TH>Comments</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {result.data.schools.length === 0 && <EmptyRow colSpan={5}>No schools.</EmptyRow>}
                      {result.data.schools.map((row) => (
                        <TR key={row.id}>
                          <TD className="text-sm font-medium">{row.name}</TD>
                          <TD className="tabular-nums">{row.registrations}</TD>
                          <TD className="tabular-nums">{row.active_accounts}</TD>
                          <TD className="tabular-nums">{row.posts}</TD>
                          <TD className="tabular-nums">{row.comments}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Daily, newest first</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="max-h-[28rem] overflow-y-auto">
                    <Table>
                      <THead>
                        <TR>
                          <TH>Day</TH>
                          <TH>Registrations</TH>
                          <TH>Posts</TH>
                          <TH>Comments</TH>
                          <TH>Active</TH>
                        </TR>
                      </THead>
                      <TBody>
                        {result.data.daily.map((row) => (
                          <TR key={row.day}>
                            <TD className="whitespace-nowrap text-xs text-muted-foreground">{row.day}</TD>
                            <TD className="tabular-nums">{row.registrations}</TD>
                            <TD className="tabular-nums">{row.posts}</TD>
                            <TD className="tabular-nums">{row.comments}</TD>
                            <TD className="tabular-nums">{row.dau}</TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </div>

            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="outline">Window</Badge> {result.data.window_days} days
              {result.data.school ? " · single school" : " · whole network"} · generated {formatDate(result.data.generated_at)}
            </p>
          </>
        )}
      </PageBody>
    </>
  );
}
