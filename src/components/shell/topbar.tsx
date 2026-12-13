import Link from "next/link";

import { AccountMenu } from "@/components/shell/account-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ROLE_LABELS, type StaffIdentity } from "@/lib/auth/policy";
import { signOutAction } from "@/lib/auth/actions";

export function Topbar({
  identity,
  email,
  title,
  description,
}: {
  identity: StaffIdentity;
  email: string | null;
  title: string;
  description: string;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="flex min-h-16 items-center gap-3 px-4 pl-14 sm:px-6 lg:pl-6">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
          <p className="truncate text-sm text-muted-foreground">{description}</p>
        </div>
        <Badge variant={identity.role === "moderator" ? "outline" : "accent"} className="hidden sm:inline-flex">
          {ROLE_LABELS[identity.role]}
        </Badge>
        <Separator orientation="vertical" className="hidden h-6 sm:block" />
        <ThemeToggle />
        <AccountMenu identity={identity} email={email} signOut={signOutAction} />
      </div>
      <nav aria-label="Breadcrumb" className="px-4 pb-2 pl-14 text-xs text-muted-foreground sm:px-6 lg:pl-6">
        <Link href="/admin" className="hover:text-foreground hover:underline">
          Command centre
        </Link>
        <span aria-hidden> / </span>
        <span aria-current="page">{title}</span>
      </nav>
    </header>
  );
}
