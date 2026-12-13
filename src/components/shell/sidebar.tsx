"use client";

import { GraduationCap, PanelLeftClose, PanelLeftOpen, Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { NAV } from "@/components/shell/nav";
import { can, ROLE_LABELS, type StaffIdentity } from "@/lib/auth/policy";
import { cn } from "@/lib/utils";

export function Sidebar({ identity, schoolCount }: { identity: StaffIdentity; schoolCount: number }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  const groups = NAV.map((group) => ({ ...group, items: group.items.filter((item) => can(identity.role, item.permission)) })).filter(
    (group) => group.items.length > 0,
  );
  const initials = identity.role === "moderator" ? "MO" : identity.role === "admin" ? "AD" : "SA";

  return (
    <>
      <button
        type="button"
        aria-label="Open navigation"
        aria-expanded={open}
        aria-controls="cc-sidebar"
        onClick={() => setOpen(true)}
        className="fixed left-3 top-3 z-30 inline-flex size-10 items-center justify-center rounded-md border border-border bg-card text-foreground shadow-sm lg:hidden"
      >
        <PanelLeftOpen aria-hidden className="size-5" />
      </button>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <aside
        id="cc-sidebar"
        aria-label="Command centre navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-sidebar text-sidebar-foreground transition-transform duration-200 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
          collapsed && "lg:w-[4.75rem]",
        )}
      >
        <div className="flex items-center gap-3 px-4 pb-3 pt-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sidebar-active text-primary-foreground" aria-hidden>
            <GraduationCap className="size-5" />
          </span>
          <div className={cn("min-w-0", collapsed && "lg:hidden")}>
            <p className="truncate text-sm font-semibold tracking-tight">ChapChap</p>
            <p className="truncate text-xs text-sidebar-muted">Command Centre</p>
          </div>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
            className="ml-auto grid size-9 place-items-center rounded-md text-sidebar-muted hover:bg-white/10 lg:hidden"
          >
            <PanelLeftClose aria-hidden className="size-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
          {groups.map((group) => (
            <div key={group.title}>
              <p className={cn("px-2 pb-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-sidebar-muted", collapsed && "lg:sr-only")}>
                {group.title}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = pathname === item.href;
                  const Icon = item.icon;
                  const content = (
                    <>
                      <Icon aria-hidden className="size-4 shrink-0" />
                      <span className={cn("flex-1 truncate", collapsed && "lg:sr-only")}>{item.label}</span>
                      {item.planned && !collapsed && <span className="text-[0.62rem] uppercase tracking-wide text-sidebar-muted">soon</span>}
                    </>
                  );
                  return (
                    <li key={item.href}>
                      {item.planned ? (
                        <span
                          aria-disabled="true"
                          title={`${item.description} — planned for a later phase`}
                          className={cn(
                            "flex cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-sidebar-muted/80",
                            collapsed && "lg:justify-center",
                          )}
                        >
                          {content}
                        </span>
                      ) : (
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          title={collapsed ? item.label : undefined}
                          className={cn(
                            "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-white/10 focus-visible:outline-primary-foreground",
                            active && "bg-white/12 font-medium text-white",
                            collapsed && "lg:justify-center",
                          )}
                        >
                          {content}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-sidebar-border p-3">
          <div className={cn("rounded-lg bg-white/5 p-3", collapsed && "lg:hidden")}>
            <div className="flex items-center gap-2 text-xs text-sidebar-muted">
              <Sparkles aria-hidden className="size-3.5" />
              <span>Phase 3 foundation</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-sidebar-muted">Moderation is enforced in Postgres. This shell only offers what your role may ask for.</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className={cn("mt-2 w-full justify-start text-sidebar-muted hover:bg-white/10 hover:text-sidebar-foreground", collapsed && "lg:justify-center")}
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-pressed={collapsed}
          >
            {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
            <span className={cn(collapsed && "lg:sr-only")}>Collapse</span>
          </Button>
        </div>
      </aside>
      <span className="sr-only">
        Signed in as {ROLE_LABELS[identity.role]}
        {identity.role === "moderator" ? ` for ${schoolCount} school${schoolCount === 1 ? "" : "s"}` : " with global scope"}. Initials {initials}.
      </span>
    </>
  );
}
