import type { Metadata } from "next";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/lib/auth/actions";

export const metadata: Metadata = { title: "Lost authenticator" };
export const dynamic = "force-dynamic";

export default function LostFactorPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Lost your authenticator?</h1>
        <p className="text-sm text-muted-foreground">There is no self-service bypass. Staff MFA removal is a privileged, audited action.</p>
      </div>
      <Alert variant="warning">
        <div>
          <AlertTitle>What happens next</AlertTitle>
          <AlertDescription className="mt-1 space-y-2">
            <p>Ask another super admin to deactivate your staff identity. Once deactivated, your account cannot use this console.</p>
            <p>Re-enrolment requires a new TOTP factor from a trusted device and a fresh invitation. Never share a one-time code with anyone, including another member of staff.</p>
          </AlertDescription>
        </div>
      </Alert>
      <form action={signOutAction}>
        <Button type="submit" variant="outline" className="w-full">
          Sign out of this device
        </Button>
      </form>
    </div>
  );
}
