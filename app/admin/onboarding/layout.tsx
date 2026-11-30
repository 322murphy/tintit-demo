import { getDb } from "@/lib/db";
import { requireStaff } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/primitives";
import { OnboardingNav } from "@/components/settings/onboarding-nav";
import { getOnboarding } from "@/lib/services/settings-admin";

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaff("settings.update");
  const db = await getDb();
  const ob = await getOnboarding(db, ctx.orgId);
  const pct = Math.round((ob.completed.length / ob.total) * 100);
  return (
    <>
      <PageHeader title="Set up your business" description="A guided path through the settings that matter before you take real bookings. Progress is saved — leave and resume anytime." />
      <div className="mb-6">
        <div className="mb-1 flex justify-between text-xs text-muted">
          <span>
            {ob.completed.length} of {ob.total} steps complete
          </span>
          <span>{pct}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <OnboardingNav completed={ob.completed} />
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </>
  );
}
