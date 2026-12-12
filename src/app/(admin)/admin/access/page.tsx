import type { Metadata } from "next";

import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBody } from "@/components/ui/page";
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { permissionPage } from "@/lib/auth/page";
import { can, ROLE_LABELS, type Permission, type StaffRole } from "@/lib/auth/policy";
import { platform } from "@/lib/data/platform";

export const metadata: Metadata = { title: "Access review" };
export const dynamic = "force-dynamic";

/** The capability matrix in policy.ts is the same table the sidebar and actions use. */
const CAPABILITIES: Array<[Permission, string]> = [
  ["dashboard.view", "Dashboard"],
  ["users.read", "Read users"],
  ["users.warn", "Warn"],
  ["users.suspend", "Suspend"],
  ["users.ban", "Ban"],
  ["users.delete", "Delete content"],
  ["posts.read", "Read content"],
  ["posts.moderate", "Moderate content"],
  ["posts.feature", "Feature"],
  ["reports.read", "Read reports"],
  ["reports.decide", "Decide reports"],
  ["announcements.publish", "Announce"],
  ["schools.codes", "Rotate join codes"],
  ["schools.manage", "Provision schools"],
  ["settings.read", "Read settings"],
  ["maintenance.manage", "Maintenance"],
  ["analytics.view", "Analytics"],
  ["audit.read", "Audit log"],
  ["dm.read", "Read DMs"],
  ["staff.manage", "Manage staff"],
];
const ROLES: StaffRole[] = ["moderator", "admin", "super_admin"];

export default async function AccessPage() {
  const { session, claims } = await permissionPage("dashboard.view");
  const staff = await platform.staff(claims);

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title="Access review" description="Who can do what, and where — derived from the policy and the database" />
      <PageBody>
        <Alert variant="info">
          <div>
            <AlertTitle>Two independent checks</AlertTitle>
            <AlertDescription className="mt-1">
              This matrix describes what the console <em>offers</em>. Postgres re-checks every call inside the gateway RPCs, so a capability missing here is still
              refused even if a request is crafted by hand.
            </AlertDescription>
          </div>
        </Alert>

        <Card>
          <CardContent className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Capability</TH>
                  {ROLES.map((role) => (
                    <TH key={role}>{ROLE_LABELS[role]}</TH>
                  ))}
                </TR>
              </THead>
              <TBody>
                {CAPABILITIES.map(([permission, label]) => (
                  <TR key={permission}>
                    <TD className="text-sm">
                      {label} <span className="ml-1 font-mono text-xs text-muted-foreground">{permission}</span>
                    </TD>
                    {ROLES.map((role) => (
                      <TD key={role}>{can(role, permission) ? <Badge variant="success">Yes</Badge> : <span className="text-xs text-muted-foreground">—</span>}</TD>
                    ))}
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Account</TH>
                  <TH>Role</TH>
                  <TH>State</TH>
                  <TH>Scope</TH>
                </TR>
              </THead>
              <TBody>
                {staff.error ? (
                  <EmptyRow colSpan={4}>
                    {staff.error === "forbidden" ? "Staff scope is only listed for super admins." : "The staff list could not be loaded."}
                  </EmptyRow>
                ) : staff.data.length === 0 ? (
                  <EmptyRow colSpan={4}>No staff accounts.</EmptyRow>
                ) : (
                  staff.data.map((member) => (
                    <TR key={member.id}>
                      <TD className="text-sm">@{member.handle ?? member.id.slice(0, 8)}</TD>
                      <TD>
                        <Badge variant={member.role === "super_admin" ? "accent" : "outline"}>{ROLE_LABELS[member.role]}</Badge>
                      </TD>
                      <TD>{member.active ? <Badge variant="success">Active</Badge> : <Badge variant="outline">Disabled</Badge>}</TD>
                      <TD className="text-sm text-muted-foreground">
                        {member.schools.length === 0 ? "All schools (global)" : member.schools.map((school) => school.name).join(", ")}
                      </TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </CardContent>
        </Card>
      </PageBody>
    </>
  );
}
