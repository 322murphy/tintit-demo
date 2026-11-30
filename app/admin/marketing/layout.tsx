import { requireStaff } from "@/lib/auth/session";
import { MarketingTabs } from "./marketing-tabs";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  await requireStaff("marketing.view");
  return (
    <>
      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">Marketing</h1>
        <p className="mt-1 text-sm text-muted">Consent-aware campaigns with approval, scheduling and results. Customers without marketing consent are never messaged.</p>
      </div>
      <MarketingTabs />
      {children}
    </>
  );
}
