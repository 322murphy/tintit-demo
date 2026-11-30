import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireStaff } from "@/lib/auth/session";
import { Card, CardBody } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { ONBOARDING_STEPS } from "@/components/settings/onboarding-steps";
import { getOnboarding } from "@/lib/services/settings-admin";

export const metadata: Metadata = { title: "Setup" };

export default async function OnboardingHome() {
  const ctx = await requireStaff("settings.update");
  const db = await getDb();
  const ob = await getOnboarding(db, ctx.orgId);
  const next = ONBOARDING_STEPS.find((s) => !ob.completed.includes(s.key));
  if (next) redirect(`/admin/onboarding/${next.key}`);
  return (
    <Card>
      <CardBody className="flex flex-col items-center gap-3 py-10 text-center">
        <CheckCircle2 className="size-10 text-success" aria-hidden />
        <h2 className="text-lg font-semibold">Setup complete</h2>
        <p className="max-w-md text-sm text-muted">Every step is done. You can revisit any step from the list, or fine-tune everything in Settings.</p>
        <div className="flex gap-2">
          <LinkButton href="/admin">Go to dashboard</LinkButton>
          <LinkButton href="/admin/settings" variant="outline">
            Open settings
          </LinkButton>
        </div>
        <ul className="mt-4 grid gap-1 text-left text-sm sm:grid-cols-2">
          {ONBOARDING_STEPS.map((s) => (
            <li key={s.key}>
              <Link href={`/admin/onboarding/${s.key}`} className="hover:underline">
                ✓ {s.title}
              </Link>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
