import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getCtx } from "@/lib/auth/session";
import { shopContact } from "@/lib/services/portal";
import { AppShell } from "@/components/portal/shell";
import type { NavItem } from "@/components/portal/nav";
import { portalLogout } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "Customer portal", template: "%s · Customer portal" }, robots: { index: false, follow: false } };

const NAV: NavItem[] = [
  { href: "/portal", label: "Overview", icon: "LayoutDashboard" },
  { href: "/portal/appointments", label: "Appointments", icon: "CalendarDays" },
  { href: "/portal/estimates", label: "Estimates", icon: "FileText" },
  { href: "/portal/invoices", label: "Invoices", icon: "Receipt" },
  { href: "/portal/warranties", label: "Warranties", icon: "ShieldCheck" },
  { href: "/portal/messages", label: "Messages", icon: "MessageSquare" },
  { href: "/portal/vehicles", label: "Vehicles", icon: "Car" },
  { href: "/portal/properties", label: "Properties", icon: "Home" },
  { href: "/portal/quotes", label: "Get a quote", icon: "Sparkles" },
  { href: "/portal/referrals", label: "Refer a friend", icon: "Gift" },
  { href: "/portal/feedback", label: "Feedback", icon: "Star" },
  { href: "/portal/profile", label: "Profile", icon: "UserRound" },
];

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  const db = await getDb();
  const company = await shopContact(db, ctx?.orgId);
  const signedIn = ctx?.kind === "customer" && ctx.customerId;
  return (
    <AppShell root="/portal" title="Customer portal" logoUrl={company.logoUrl} companyName={company.name} user={signedIn ? { name: ctx.name, subtitle: ctx.email } : null} nav={signedIn ? NAV : null} logout={signedIn ? portalLogout : undefined}>
      {children}
    </AppShell>
  );
}
