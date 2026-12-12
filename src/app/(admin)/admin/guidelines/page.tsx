import type { Metadata } from "next";

import { CommandPanel } from "@/components/platform/command-form";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { PageBody } from "@/components/ui/page";
import { Textarea } from "@/components/ui/textarea";
import { guidelinePublishAction } from "@/lib/actions/platform";
import { permissionPage } from "@/lib/auth/page";
import { platform } from "@/lib/data/platform";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Community guidelines" };
export const dynamic = "force-dynamic";

export default async function GuidelinesPage() {
  const { session, claims } = await permissionPage("announcements.publish");
  const result = await platform.guidelines(claims);
  const versions = result.data ?? [];
  const current = versions.find((version) => version.published);

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Community guidelines" description="The rules students see, versioned and auditable" />
      <PageBody>
        <Alert variant="info">
          <div>
            <AlertTitle>{current ? `Version ${current.version} is live` : "No published version"}</AlertTitle>
            <AlertDescription className="mt-1">
              Publishing creates a new immutable version — earlier text is never edited, so a moderation decision can always be traced to the rules in force at the
              time. A draft version can be saved without publishing it.
            </AlertDescription>
          </div>
        </Alert>

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">Guidelines could not be loaded.</CardContent>
          </Card>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <CommandPanel title="Publish a new version" description="This becomes the version the mobile app shows." action={guidelinePublishAction} submitLabel="Publish version">
              <div className="space-y-1">
                <Label htmlFor="body">Guidelines text</Label>
                <Textarea id="body" name="body" required defaultValue={current?.body ?? ""} rows={14} maxLength={20000} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="publish">Release</Label>
                <select id="publish" name="publish" defaultValue="on" className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                  <option value="on">Publish immediately</option>
                  <option value="off">Save as draft</option>
                </select>
              </div>
            </CommandPanel>

            <Card>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {versions.length === 0 && <li className="px-3 py-6 text-sm text-muted-foreground">No versions yet.</li>}
                  {versions.map((version) => (
                    <li key={version.version} className="space-y-2 px-3 py-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">Version {version.version}</span>
                        {version.published ? <Badge variant="success">Published</Badge> : <Badge variant="outline">Draft</Badge>}
                        <span className="ml-auto text-xs text-muted-foreground">{formatDate(version.created_at)}</span>
                      </div>
                      <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">{version.body}</pre>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        )}
      </PageBody>
    </>
  );
}
