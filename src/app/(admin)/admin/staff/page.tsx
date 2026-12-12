import type { Metadata } from "next";

import { CommandForm } from "@/components/platform/command-form";
import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { staffSetAction } from "@/lib/actions/platform";
import { pageContext } from "@/lib/auth/page";
import { ROLE_LABELS } from "@/lib/auth/policy";
import { platform } from "@/lib/data/platform";
import { listSchools } from "@/lib/data/schools";

export const metadata: Metadata = { title: "Staff & permissions" };
export const dynamic = "force-dynamic";

const ROLES = [
  { value: "moderator", label: ROLE_LABELS.moderator },
  { value: "admin", label: ROLE_LABELS.admin },
  { value: "super_admin", label: ROLE_LABELS.super_admin },
];

export default async function StaffPage() {
  const [{ session, claims }, schools] = await Promise.all([pageContext(), listSchools()]);
  const result = await platform.staff(claims);
  const staff = result.data ?? [];

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Staff &amp; permissions" description="Roles, school scope and end dates for console access" />
      <PageBody>
        <Alert variant="warning">
          <div>
            <AlertTitle>Access is decided in Postgres</AlertTitle>
            <AlertDescription className="mt-1">
              A moderator needs at least one school; no other role may hold one. The last active super admin cannot demote or disable themselves — that rule is
              enforced by the database, not this form.
            </AlertDescription>
          </div>
        </Alert>

        {result.error ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              {result.error === "forbidden" ? "Only super admins can manage staff access." : "The staff list could not be loaded."}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>Account</TH>
                    <TH>Role</TH>
                    <TH>State</TH>
                    <TH>Schools</TH>
                    <TH>Actions</TH>
                  </TR>
                </THead>
                <TBody>
                  {staff.length === 0 && <EmptyRow colSpan={5}>No staff accounts.</EmptyRow>}
                  {staff.map((member) => (
                    <TR key={member.id}>
                      <TD className="text-sm">
                        <span className="font-medium">@{member.handle ?? "unknown"}</span>
                        {member.self && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                      </TD>
                      <TD>
                        <Badge variant={member.role === "super_admin" ? "accent" : "outline"}>{ROLE_LABELS[member.role]}</Badge>
                      </TD>
                      <TD>{member.active ? <Badge variant="success">Active</Badge> : <Badge variant="outline">Disabled</Badge>}</TD>
                      <TD className="text-sm text-muted-foreground">
                        {member.schools.length === 0 ? "All schools (global)" : member.schools.map((school) => school.name).join(", ")}
                      </TD>
                      <TD>
                        <CommandForm
                          label="Edit access"
                          title="Set staff access"
                          description="Applies the role, scope and state in one audited step. Disabling keeps the history."
                          action={staffSetAction}
                          variant="outline"
                          extra={{ target: member.id }}
                          selects={[
                            { name: "new_role", label: "Role", defaultValue: member.role, options: ROLES },
                            {
                              name: "enabled",
                              label: "State",
                              defaultValue: member.active ? "on" : "off",
                              options: [
                                { value: "on", label: "Active" },
                                { value: "off", label: "Disabled" },
                              ],
                            },
                          ]}
                          checkboxColumns={2}
                          checkboxes={
                            schools.length > 0
                              ? schools.slice(0, 12).map((school) => ({
                                  name: "schools",
                                  label: school.name,
                                  defaultChecked: member.schools.some((assigned) => assigned.id === school.id),
                                }))
                              : []
                          }
                        />
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        )}
        <p className="text-xs text-muted-foreground">
          School checkboxes apply to moderators only. A global role (admin, super admin) covers every school in the network and cannot be scoped down.
        </p>
      </PageBody>
    </>
  );
}
