import Link from "next/link";
import { Rocket } from "lucide-react";
import { getDb } from "@/lib/db";
import { getOnboarding } from "@/lib/services/settings-admin";
import { ONBOARDING_STEPS } from "./onboarding-steps";

/**
 * Dashboard banner: “Setup x of y complete — Continue setup”.
 * Renders nothing once every setup step is complete.
 */
export async function OnboardingBanner({ orgId }: { orgId: string }) {
  const db = await getDb();
  const ob = await getOnboarding(db, orgId);
  if (ob.done) return null;
  const next = ONBOARDING_STEPS.find((s) => !ob.completed.includes(s.key));
  const pct = Math.round((ob.completed.length / ob.total) * 100);
  return (
    <div className="mb-6 flex flex-wrap items-center gap-4 rounded-xl border border-brand/40 bg-brand/10 px-4 py-3">
      <Rocket className="size-5 shrink-0 text-fg" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-fg">
          Setup {ob.completed.length} of {ob.total} complete
        </p>
        <p className="text-xs text-muted">{next ? `Next: ${next.title} — ${next.description}` : "Finish the remaining steps to go live."}</p>
        <div className="mt-2 h-1.5 max-w-sm overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <Link href={next ? `/admin/onboarding/${next.key}` : "/admin/onboarding"} className="inline-flex h-8 items-center rounded-lg bg-brand px-3 text-sm font-semibold text-brand-ink hover:brightness-95">
        Continue setup
      </Link>
    </div>
  );
}
