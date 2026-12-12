"use client";

import { LogOut, ShieldQuestion } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_LABELS, type StaffIdentity } from "@/lib/auth/policy";

export function AccountMenu({ identity, email, signOut }: { identity: StaffIdentity; email: string | null; signOut: () => Promise<void> }) {
  const initials = (email ?? identity.userId).slice(0, 2).toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Account menu" className="rounded-full">
          <Avatar>
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="flex flex-col gap-1 py-2">
          <span className="truncate text-sm font-medium text-foreground">{email ?? identity.userId}</span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant={identity.role === "moderator" ? "outline" : "accent"}>{ROLE_LABELS[identity.role]}</Badge>
            {identity.role === "moderator" ? `${identity.schools.length} school(s)` : "Global scope"}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href="/mfa/lost">
            <ShieldQuestion aria-hidden className="size-4" />
            Lost authenticator
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault();
            void signOut();
          }}
        >
          <LogOut aria-hidden className="size-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
