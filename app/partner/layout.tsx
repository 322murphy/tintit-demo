import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getCtx } from "@/lib/auth/session";
import { shopContact } from "@/lib/services/portal";
import { partnerAccount } from "@/lib/services/partner";
import { AppShell } from "@/components/portal/shell";
import type { NavItem } from "@/components/portal/nav";
import { partnerLogout } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "Partner portal", template: "%s · Partner portal" }, robots: { index: false, follow: false } };

const NAV: NavItem[] = [
  { href: "/partner", label: "Dashboard", icon: "LayoutDashboard" },
  { href: "/partner/requests/new", label: "New request", icon: "ClipboardPlus" },
  { href: "/partner/vehicles", label: "Vehicles", icon: "Truck" },
  { href: "/partner/jobs", label: "Jobs", icon: "Wrench" },
  { href: "/partner/invoices", label: "Invoices", icon: "Receipt" },
  { href: "/partner/history", label: "History", icon: "History" },
];

export default async function PartnerLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  const db = await getDb();
  const company = await shopContact(db, ctx?.orgId);
  const signedIn = ctx?.kind === "partner" && ctx.fleetAccountId;
  const account = signedIn ? await partnerAccount(db, { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId! }).catch(() => null) : null;
  return (
    <AppShell root="/partner" title="Partner portal" logoUrl={company.logoUrl} companyName={company.name} user={signedIn ? { name: ctx.name, subtitle: account?.name ?? null } : null} nav={signedIn ? NAV : null} logout={signedIn ? partnerLogout : undefined}>
      {children}
    </AppShell>
  );
}
