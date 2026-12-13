import { notFound } from "next/navigation";

import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { StaffIdentity } from "@/lib/auth/policy";

export const dynamic = "force-dynamic";

/**
 * Local design review only. Never rendered in a production build: both the
 * build-time NODE_ENV check and an explicit opt-in flag must pass. It renders
 * static markup with a fixture identity, performs no database call, and is not
 * linked from the app.
 */
export default async function DesignPreview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production" || process.env.CC_DESIGN_PREVIEW !== "1") notFound();
  const params = await searchParams;
  const role = params.role === "moderator" ? "moderator" : params.role === "super_admin" ? "super_admin" : "admin";
  const identity: StaffIdentity = { userId: "00000000-0000-4000-8000-000000000000", role, schools: role === "moderator" ? ["a", "b"] : [] };

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[auto_1fr]">
      <Sidebar identity={identity} schoolCount={identity.schools.length} />
      <div className="min-w-0">
        <Topbar identity={identity} email="staff@example.com" title="Dashboard" description="Design preview with fixture data" />
        <main id="main" className="space-y-5 p-4 sm:p-6">
          <Card>
            <CardHeader>
              <CardTitle>Shell preview</CardTitle>
              <CardDescription>Fixture identity — no session, no database, never built for production.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Badge>Role: {role}</Badge>
              <Badge variant="success">Light/dark</Badge>
              <Badge variant="accent">Responsive</Badge>
            </CardContent>
          </Card>
          <div className="grid gap-4 md:grid-cols-3">
            {["Signals", "Queue", "Coverage"].map((title) => (
              <Card key={title}>
                <CardHeader>
                  <CardTitle>{title}</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">Placeholder metric block.</CardContent>
              </Card>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
