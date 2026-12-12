import { Wrench } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { CommandPanel } from "@/components/platform/command-form";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { PageBody } from "@/components/ui/page";
import { settingsUpdateAction } from "@/lib/actions/platform";
import { permissionPage } from "@/lib/auth/page";
import { platform } from "@/lib/data/platform";

export const metadata: Metadata = { title: "Maintenance" };
export const dynamic = "force-dynamic";

export default async function MaintenancePage() {
  const { session, claims } = await permissionPage("maintenance.manage");
  const result = await platform.settings(claims);

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Maintenance" description="Put the mobile app into read-only mode with a stated reason" />
      <PageBody>
        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only super admins can put the platform into maintenance." : "Platform settings could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <>
            <Alert variant={result.data.maintenance ? "warning" : "info"}>
              <div>
                <AlertTitle className="flex items-center gap-2">
                  <Wrench aria-hidden className="size-4" />
                  {result.data.maintenance ? "Read-only mode is on" : "Read-only mode is off"}
                </AlertTitle>
                <AlertDescription className="mt-1">
                  {result.data.maintenance
                    ? result.data.notice || "No notice text is set."
                    : "Students can read and write normally. Switching it on refuses every write at the database, not just in the app."}
                </AlertDescription>
              </div>
            </Alert>

            <CommandPanel
              title="Change read-only mode"
              description="The notice below is shown to every student while the mode is on."
              action={settingsUpdateAction}
              submitLabel="Apply"
            >
              <div className="space-y-1">
                <Label htmlFor="maintenance">Mode</Label>
                <select id="maintenance" name="maintenance" defaultValue={result.data.maintenance ? "on" : "off"} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                  <option value="off">Off</option>
                  <option value="on">On — read-only</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="notice">Notice</Label>
                <textarea
                  id="notice"
                  name="notice"
                  defaultValue={result.data.notice ?? ""}
                  rows={4}
                  maxLength={500}
                  className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                  placeholder="Why the platform is read-only, and for how long."
                />
              </div>
            </CommandPanel>

            <p className="text-sm text-muted-foreground">
              <Badge variant="outline">Audited</Badge> Both switching on and switching off write a <code>maintenance</code> row with your identity, the previous
              state and the new one. See the <Link href="/admin/audit?action=maintenance" className="underline">audit log</Link>.
            </p>
          </>
        )}
      </PageBody>
    </>
  );
}
