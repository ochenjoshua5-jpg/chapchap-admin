import { requireStaffPage } from "@/lib/auth/actions";
import { Sidebar } from "@/components/shell/sidebar";

export const dynamic = "force-dynamic";

/**
 * Every request under /admin re-verifies the session, MFA and staff identity in
 * Postgres before any child renders. A stale cookie cannot bypass this, and the
 * proxy only performs the cheap redirect.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireStaffPage();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[auto_1fr]">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Sidebar identity={session.identity} schoolCount={session.identity.schools.length} />
      <div className="flex min-w-0 flex-col">{children}</div>
    </div>
  );
}
