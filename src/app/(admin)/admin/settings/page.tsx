import type { Metadata } from "next";

import { CommandPanel } from "@/components/platform/command-form";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { PageBody, Stat } from "@/components/ui/page";
import { settingsUpdateAction } from "@/lib/actions/platform";
import { permissionPage } from "@/lib/auth/page";
import { platform } from "@/lib/data/platform";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

/**
 * Maintenance lives here and on /admin/maintenance. Both screens call the same
 * audited RPC: there is no second code path that could set read-only mode without
 * writing an audit row.
 */
export default async function SettingsPage() {
  const { session, claims } = await permissionPage("maintenance.manage");
  const result = await platform.settings(claims);

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Settings" description="Platform configuration, read-only mode and the live notice" />
      <PageBody>
        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only super admins can read or change platform settings." : "Settings could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Read-only mode" value={result.data.maintenance ? "On" : "Off"} hint="Blocks writes, keeps reads" />
              <Stat label="Active staff" value={result.data.admin_count} hint="Console accounts" />
              <Stat label="Active schools" value={result.data.school_count} hint="Excluding archived" />
              <Stat label="Guidelines" value={result.data.guidelines_version ? `v${result.data.guidelines_version}` : "draft"} hint="Published version" />
            </div>

            {result.data.maintenance && (
              <Alert variant="warning">
                <div>
                  <AlertTitle>Read-only mode is active</AlertTitle>
                  <AlertDescription className="mt-1">{result.data.notice || "No notice text was given, so the mobile app shows its default message."}</AlertDescription>
                </div>
              </Alert>
            )}

            <div className="grid gap-5 lg:grid-cols-2">
              <CommandPanel title="Status & notice" description="Everything here is shown to every student inside the app." action={settingsUpdateAction} submitLabel="Apply settings">
                <div className="space-y-1">
                  <Label htmlFor="maintenance">Read-only mode</Label>
                  <select id="maintenance" name="maintenance" defaultValue={result.data.maintenance ? "on" : "off"} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                    <option value="off">Off — students can read and write</option>
                    <option value="on">On — writes are refused</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="notice">Notice shown in the app</Label>
                  <textarea
                    id="notice"
                    name="notice"
                    defaultValue={result.data.notice ?? ""}
                    maxLength={500}
                    rows={4}
                    className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                    placeholder="For example: Exams week — posting is paused until Monday."
                  />
                </div>
              </CommandPanel>

              <Card>
                <CardHeader>
                  <CardTitle>What these settings do</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm text-muted-foreground">
                  <p>
                    <Badge variant="outline">Read-only</Badge> is enforced by the same RLS helpers the mobile app already uses, so it cannot be bypassed by an old
                    app version.
                  </p>
                  <p>
                    <Badge variant="outline">Guidelines</Badge> are published from the guidelines screen as a new immutable version.
                  </p>
                  <p>
                    <Badge variant="outline">Join codes</Badge> are per school and rotated from the schools screen; each rotation is logged with its expiry.
                  </p>
                  <p className="text-xs">Every change on this page is applied by one audited RPC. There is no unlogged configuration path.</p>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}
