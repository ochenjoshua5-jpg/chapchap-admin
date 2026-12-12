import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-sm space-y-4">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">404</p>
        <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
        <p className="text-sm text-muted-foreground">This page either does not exist or is outside your assigned scope.</p>
        <Button asChild>
          <Link href="/admin">Back to the dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
