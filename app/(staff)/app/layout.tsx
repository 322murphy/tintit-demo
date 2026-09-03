import { requireStaff } from "@/lib/actions/auth";
import { StaffShell } from "@/components/staff/shell";

export const dynamic = "force-dynamic";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStaff();
  return <StaffShell user={user}>{children}</StaffShell>;
}
