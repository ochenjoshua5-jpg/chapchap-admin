import { ArchiveRestore, KeyRound } from "lucide-react";
import type { Metadata } from "next";

import { CommandForm } from "@/components/platform/command-form";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody, PageHeaderActions } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { schoolArchiveAction, schoolCodeAction, schoolUpsertAction } from "@/lib/actions/platform";
import { permissionPage } from "@/lib/auth/page";
import { can } from "@/lib/auth/policy";
import { platform } from "@/lib/data/platform";
import { formatDate, futureLocalInput } from "@/lib/format";

export const metadata: Metadata = { title: "Schools & codes" };
export const dynamic = "force-dynamic";

export default async function SchoolsPage() {
  const { session, claims } = await permissionPage("settings.read");
  const result = await platform.schools(claims);
  const schools = result.data ?? [];
  const active = schools.filter((school) => !school.archived_at);

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Schools & codes" description="Provision schools, rotate join codes, archive a campus" />
      <PageBody>
        <Alert variant="info">
          <div>
            <AlertTitle>{schools.length} schools · {active.length} active</AlertTitle>
            <AlertDescription className="mt-1">
              Join codes are stored as a SHA-256 hash and shown once. Archiving a school hides it from provisioning without deleting a single student record.
            </AlertDescription>
          </div>
        </Alert>

        <PageHeaderActions>
          {can(session.identity.role, "schools.manage") && (
          <CommandForm
            label="New school"
            title="Create school"
            description="A school belongs to the single network. The handle suffix is the local part students see, for example .namugongo."
            action={schoolUpsertAction}
            inputs={[
              { name: "name", label: "School name", placeholder: "Namugongo Secondary" },
              { name: "suffix", label: "Handle suffix", placeholder: ".namugongo" },
            ]}
          />
          )}
        </PageHeaderActions>

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only admins can manage schools and join codes." : "The school list could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>School</TH>
                    <TH>Suffix</TH>
                    <TH>Students</TH>
                    <TH>Join code</TH>
                    <TH>State</TH>
                    <TH>Created</TH>
                    <TH>Actions</TH>
                  </TR>
                </THead>
                <TBody>
                  {schools.length === 0 && <EmptyRow colSpan={7}>No schools yet. Create the first one.</EmptyRow>}
                  {schools.map((school) => (
                    <TR key={school.id}>
                      <TD className="font-medium">{school.name}</TD>
                      <TD className="font-mono text-xs text-muted-foreground">{school.handle_suffix}</TD>
                      <TD className="tabular-nums">{school.students}</TD>
                      <TD className="whitespace-nowrap text-xs">
                        {school.code_configured ? (
                          <Badge variant={school.code_expired ? "warning" : "success"}>
                            {school.code_expired ? "Expired" : `Until ${formatDate(school.code_expires_at)}`}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">Not configured</span>
                        )}
                      </TD>
                      <TD>{school.archived_at ? <Badge variant="destructive">Archived</Badge> : <Badge variant="success">Active</Badge>}</TD>
                      <TD className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(school.created_at)}</TD>
                      <TD>
                        <div className="flex flex-wrap gap-1.5">
                          {can(session.identity.role, "schools.manage") && (
                          <CommandForm
                            label="Rename"
                            title="Rename school"
                            description="Renaming keeps the id and every student attached to it."
                            action={schoolUpsertAction}
                            variant="outline"
                            extra={{ school: school.id }}
                            inputs={[
                              { name: "name", label: "School name", defaultValue: school.name },
                              { name: "suffix", label: "Handle suffix", defaultValue: school.handle_suffix },
                            ]}
                          />
                          )}
                          <CommandForm
                            label="Rotate code"
                            title="Rotate join code"
                            description="Generates a new code and shows it once. Existing codes stop working immediately."
                            action={schoolCodeAction}
                            extra={{ school: school.id }}
                            secretLabel="New join code"
                            inputs={[{ name: "expires", label: "Code expires", type: "datetime-local", defaultValue: futureLocalInput(24 * 30) }]}
                          />
                          {can(session.identity.role, "schools.manage") && (
                          <CommandForm
                            label={school.archived_at ? "Restore" : "Archive"}
                            title={school.archived_at ? "Restore school" : "Archive school"}
                            description={
                              school.archived_at
                                ? "Restores the school to provisioning and makes its notices visible again."
                                : "Hides the school from provisioning. Student data and history are kept."
                            }
                            action={schoolArchiveAction}
                            variant={school.archived_at ? "outline" : "destructive"}
                            extra={{ school: school.id, op: school.archived_at ? "restore" : "archive" }}
                          />
                          )}
                        </div>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        )}

        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <KeyRound aria-hidden className="size-3.5" /> Join codes are never logged, never emailed and never shown again after this screen closes.
        </p>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ArchiveRestore aria-hidden className="size-3.5" /> Every change on this page writes exactly one audit row with your identity and reason.
        </p>
      </PageBody>
    </>
  );
}
