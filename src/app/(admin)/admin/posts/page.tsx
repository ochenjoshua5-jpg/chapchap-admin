import type { Metadata } from "next";
import Link from "next/link";

import { FilterBar } from "@/components/moderation/filters";
import { Pager } from "@/components/moderation/pager";
import { ContentState } from "@/components/moderation/status";
import { Topbar } from "@/components/shell/topbar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";
import { listSchools } from "@/lib/data/schools";
import { formatDate, truncate } from "@/lib/format";

export const metadata: Metadata = { title: "Posts & comments" };
export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined);

export default async function PostsPage({ searchParams }: { searchParams: Search }) {
  const [{ session, claims }, params, schools] = await Promise.all([pageContext(), searchParams, listSchools()]);
  const result = await data.posts(claims, { q: one(params.q), school: one(params.school), state: one(params.state), kind: one(params.kind), author: one(params.author), cursor: one(params.cursor) });

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Posts & comments" description="Hide, restore, feature or delete content in scope" />
      <PageBody>
        <FilterBar
          searchPlaceholder="Search post text"
          showSchool={session.identity.role !== "moderator"}
          schools={schools}
          selects={[
            {
              name: "state",
              label: "State",
              options: [
                { value: "visible", label: "Visible" },
                { value: "hidden", label: "Hidden" },
                { value: "deleted", label: "Deleted" },
                { value: "featured", label: "Featured" },
                { value: "reported", label: "Reported" },
              ],
            },
            {
              name: "kind",
              label: "Kind",
              options: [
                { value: "post", label: "Root posts" },
                { value: "comment", label: "Comments" },
                { value: "quote", label: "Quotes" },
              ],
            },
          ]}
        />

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">Content could not be loaded.</CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>Content</TH>
                    <TH>Author</TH>
                    <TH>School</TH>
                    <TH>State</TH>
                    <TH>Reports</TH>
                    <TH>Posted</TH>
                  </TR>
                </THead>
                <TBody>
                  {result.data.items.length === 0 && <EmptyRow colSpan={6}>Nothing matches these filters.</EmptyRow>}
                  {result.data.items.map((post) => (
                    <TR key={post.id}>
                      <TD className="max-w-md">
                        <Link href={`/admin/posts/${post.id}`} className="hover:underline">
                          {truncate(post.body, 110) || <span className="italic text-muted-foreground">(media only)</span>}
                        </Link>
                      </TD>
                      <TD className="whitespace-nowrap text-sm">
                        <Link href={`/admin/users/${post.author_id}`} className="hover:underline">
                          @{post.handle}
                        </Link>
                      </TD>
                      <TD className="text-sm text-muted-foreground">{post.school_name}</TD>
                      <TD>
                        <ContentState hidden_at={post.hidden_at} deleted_at={post.deleted_at} featured={post.featured} />
                      </TD>
                      <TD>
                        {post.report_count > 0 ? <Badge variant="warning">{post.report_count}</Badge> : <span className="text-muted-foreground">0</span>}
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(post.created_at)}</TD>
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
