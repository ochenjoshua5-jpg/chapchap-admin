import { requireStaffPage } from "@/lib/auth/staff";

export default async function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  await requireStaffPage();
  return <>{children}</>;
}
