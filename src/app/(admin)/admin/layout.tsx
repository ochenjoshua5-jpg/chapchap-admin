import { requireStaffPage } from "@/lib/auth/actions";

export default async function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  await requireStaffPage();
  return <>{children}</>;
}
