import type { Metadata } from "next";

import { MediaCard } from "@/components/moderation/media-card";
import { FilterBar } from "@/components/moderation/filters";
import { Pager } from "@/components/moderation/pager";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { pageContext } from "@/lib/auth/page";
import { data } from "@/lib/data/moderation";

export const metadata: Metadata = { title: "Media" };
export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined);

export default async function MediaPage({ searchParams }: { searchParams: Search }) {
  const [{ session, claims }, params] = await Promise.all([pageContext(), searchParams]);
  const result = await data.blobs(claims, { state: one(params.state), cursor: one(params.cursor) });

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Media" description="Content-addressed uploads across every school in scope" />
      <PageBody>
        <FilterBar
          searchPlaceholder="Media is searched by content hash in the post view"
          selects={[
            {
              name: "state",
              label: "State",
              options: [
                { value: "visible", label: "Visible" },
                { value: "hidden", label: "Hidden" },
              ],
            },
          ]}
        />

        <Alert variant="info">
          <div>
            <AlertTitle>Why there are no thumbnails</AlertTitle>
            <AlertDescription className="mt-1">
              The dashboard never proxies media bytes. A preview needs a staff storage read policy and its own audit verb; until those ship, moderators work from
              the hash, type, size and attach count shown here. Hiding a file removes it from every feed without deleting the object.
            </AlertDescription>
          </div>
        </Alert>

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only admins can browse the media library." : "Media could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3">
              {result.data.items.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No media matches this filter.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {result.data.items.map((blob) => (
                    <div key={blob.id} className="space-y-1">
                      <MediaCard blob={blob} role={session.identity.role} />
                      <p className="px-1 text-xs text-muted-foreground">
                        @{blob.handle} · attached to {blob.attached} post{blob.attached === 1 ? "" : "s"}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              <Pager next={result.data.next} count={result.data.items.length} pageSize={result.data.page_size} />
            </CardContent>
          </Card>
        )}
      </PageBody>
    </>
  );
}
