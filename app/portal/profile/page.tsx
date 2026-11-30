import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { portalCustomer } from "@/lib/services/portal";
import { PortalTitle } from "@/components/portal/shell";
import { PortalCard } from "@/components/portal/open-doc";
import { PreferencesForm, ProfileForm } from "@/components/portal/forms";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const c = await portalCustomer(db, ctx.orgId, ctx.customerId);
  if (!c) notFound();
  return (
    <div className="space-y-6">
      <PortalTitle title="Profile" description="Your contact details and how we can reach you." />
      <PortalCard title="Contact details">
        <ProfileForm firstName={c.firstName ?? ""} lastName={c.lastName ?? ""} phone={c.phone ?? ""} email={c.email ?? ctx.email} />
      </PortalCard>
      <PortalCard title="Communication preferences">
        <PreferencesForm marketingEmail={c.marketingEmailOptIn} marketingSms={c.marketingSmsOptIn} serviceSms={!c.smsOptedOut} />
      </PortalCard>
    </div>
  );
}
