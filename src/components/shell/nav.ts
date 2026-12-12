import {
  Activity,
  BadgeCheck,
  BookOpenText,
  Building2,
  Flag,
  Gauge,
  History,
  Images,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  MessageSquareLock,
  ScrollText,
  Settings2,
  ShieldCheck,
  Users,
  Wrench,
} from "lucide-react";

import type { Permission } from "@/lib/auth/policy";

export type NavItem = {
  href: string;
  label: string;
  permission: Permission;
  icon: typeof Gauge;
  /** Not implemented yet: rendered as a disabled "planned" row rather than a link. */
  planned?: boolean;
  description: string;
};

export type NavGroup = { title: string; items: NavItem[] };

/**
 * Navigation mirrors the database permissions in 018, not a hand-written role
 * list, so a role change automatically changes what the sidebar offers.
 */
export const NAV: NavGroup[] = [
  {
    title: "Overview",
    items: [{ href: "/admin", label: "Dashboard", permission: "dashboard.view", icon: LayoutDashboard, planned: true, description: "Live platform health" }],
  },
  {
    title: "Community",
    items: [
      { href: "/admin/posts", label: "Posts & comments", permission: "posts.read", icon: BookOpenText, description: "Hidden, featured and reported content" },
      { href: "/admin/media", label: "Media", permission: "posts.read", icon: Images, description: "Content-addressed uploads" },
      { href: "/admin/reports", label: "Reports", permission: "reports.read", icon: Flag, description: "Triage queue and appeals" },
      { href: "/admin/messages", label: "Message oversight", permission: "dm.read", icon: MessageSquareLock, description: "Audited, reason-required access" },
      { href: "/admin/messages/audit", label: "Oversight audit", permission: "dm.read", icon: History, description: "Who read which conversation" },
    ],
  },
  {
    title: "People & access",
    items: [
      { href: "/admin/users", label: "Users", permission: "users.read", icon: Users, description: "Warnings, suspensions, bans" },
      { href: "/admin/schools", label: "Schools & codes", permission: "settings.read", icon: Building2, planned: true, description: "Networks, schools, join codes" },
      { href: "/admin/staff", label: "Staff & permissions", permission: "staff.manage", icon: ShieldCheck, planned: true, description: "Roles and school scope" },
    ],
  },
  {
    title: "Platform",
    items: [
      { href: "/admin/announcements", label: "Announcements", permission: "announcements.publish", icon: Megaphone, planned: true, description: "Trusted platform notices" },
      { href: "/admin/maintenance", label: "Maintenance", permission: "maintenance.manage", icon: Wrench, planned: true, description: "Read-only mode with notice" },
      { href: "/admin/settings", label: "Settings", permission: "settings.read", icon: Settings2, planned: true, description: "Platform configuration" },
      { href: "/admin/analytics", label: "Analytics", permission: "analytics.view", icon: Activity, planned: true, description: "Genuine engagement, from source" },
      { href: "/admin/audit", label: "Audit log", permission: "audit.read", icon: ScrollText, planned: true, description: "Append-only record of actions" },
    ],
  },
  {
    title: "Reference",
    items: [
      { href: "/admin/guidelines", label: "Community guidelines", permission: "dashboard.view", icon: BadgeCheck, planned: true, description: "Published rules" },
      { href: "/admin/access", label: "Access review", permission: "schools.codes", icon: KeyRound, planned: true, description: "Who can do what, where" },
    ],
  },
];
