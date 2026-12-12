import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { Topbar } from "@/components/shell/topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NAV } from "@/components/shell/nav";
import { requireStaffPage } from "@/lib/auth/actions";
import { can, ROLE_LABELS } from "@/lib/auth/policy";

export const metadata: Metadata = { title: "Planned module" };

/**
 * Placeholder for modules scheduled for later phases. It resolves the requested
 * section through the same permission table as the sidebar, so an out-of-scope
 * or unknown route is a 404 rather than an empty page.
 */
export default async function PlannedSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const session = await requireStaffPage();
  const item = NAV.flatMap((group) => group.items).find((entry) => entry.href === `/admin/${section}`);
  if (!item || !can(session.identity.role, item.permission)) notFound();

  return (
    <>
      <Topbar identity={session.identity} email={session.email} title={item.label} description={item.description} />
      <main id="main" className="flex-1 space-y-5 p-4 sm:p-6">
        <Card>
          <CardHeader>
            <CardTitle>{item.label}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>{item.description}. This screen is scheduled for a later phase.</p>
            <Badge variant="accent">Planned</Badge>
          </CardContent>
        </Card>
        <Alert variant="info">
          <div>
            <AlertTitle>Foundation only</AlertTitle>
            <AlertDescription className="mt-1">
              Authorisation, MFA and audit guarantees already exist in the database. No data-changing control is exposed until its module is implemented and verified.
            </AlertDescription>
          </div>
        </Alert>
        <p className="text-xs text-muted-foreground">
          Viewing as {ROLE_LABELS[session.identity.role]}
          {session.identity.role === "moderator" ? ` (${session.identity.schools.length} school(s))` : " (global)"}.
        </p>
      </main>
    </>
  );
}
