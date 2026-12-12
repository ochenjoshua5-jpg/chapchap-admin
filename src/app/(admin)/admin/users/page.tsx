import type { Metadata } from "next";
import Link from "next/link";

import { FilterBar } from "@/components/moderation/filters";
import { Pager } from "@/components/moderation/pager";
import { UserStateBadges } from "@/components/moderation/status";
import { Topbar } from "@/components/shell/topbar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";
import { listSchools } from "@/lib/data/schools";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Users" };
export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined);

export default async function UsersPage({ searchParams }: { searchParams: Search }) {
  const [{ session, claims }, params, schools] = await Promise.all([pageContext(), searchParams, listSchools()]);
  const result = await data.users(claims, { q: one(params.q), school: one(params.school), state: one(params.state), cursor: one(params.cursor) });

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Users" description="Search, inspect and moderate accounts in scope" />
      <PageBody>
        <FilterBar
          searchPlaceholder="Handle or display name"
          showSchool={session.identity.role !== "moderator"}
          schools={schools}
          selects={[
            {
              name: "state",
              label: "State",
              options: [
                { value: "active", label: "Active" },
                { value: "warned", label: "Warned" },
                { value: "suspended", label: "Suspended" },
                { value: "blocked", label: "Blocked" },
                { value: "banned", label: "Banned" },
                { value: "deleted", label: "Deleted" },
              ],
            },
          ]}
        />

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Your role cannot read this school's users." : "The user list could not be loaded. Try again."}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>User</TH>
                    <TH>School</TH>
                    <TH>State</TH>
                    <TH>Posts</TH>
                    <TH>Reports</TH>
                    <TH>Joined</TH>
                  </TR>
                </THead>
                <TBody>
                  {result.data.items.length === 0 && <EmptyRow colSpan={6}>No accounts match these filters.</EmptyRow>}
                  {result.data.items.map((user) => (
                    <TR key={user.id}>
                      <TD>
                        <Link href={`/admin/users/${user.id}`} className="font-medium text-primary hover:underline">
                          @{user.handle}
                        </Link>
                        <p className="text-xs text-muted-foreground">{user.display_name || "No display name"}</p>
                      </TD>
                      <TD className="text-sm">{user.school_name}</TD>
                      <TD>
                        <UserStateBadges user={user} />
                      </TD>
                      <TD className="tabular-nums">{user.live_posts}</TD>
                      <TD className="tabular-nums">
                        {user.reports > 0 ? <Badge variant="warning">{user.reports}</Badge> : <span className="text-muted-foreground">0</span>}
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(user.created_at)}</TD>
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
