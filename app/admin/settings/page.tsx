import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardBody, PageHeader, Badge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from "@/components/settings/sections";
import { getOnboarding } from "@/lib/services/settings-admin";
import { sectionVisible } from "./guard";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsHome() {
  const ctx = await requireStaff("settings.view");
  const db = await getDb();
  const ob = await getOnboarding(db, ctx.orgId);
  const visible = SETTINGS_SECTIONS.filter((s) => sectionVisible(ctx, s));
  return (
    <>
      <PageHeader title="Settings" description="Everything about how your business runs — saved, validated and recorded in the audit log." />
      {can(ctx, "settings.update") ? (
        <Card className="mb-6">
          <CardBody className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Guided setup</p>
              <p className="text-xs text-muted">
                {ob.done ? "All setup steps are complete. You can revisit any step." : `${ob.completed.length} of ${ob.total} steps complete.`}
              </p>
              <div className="mt-2 h-2 max-w-md overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={ob.total} aria-valuenow={ob.completed.length} aria-label="Setup progress">
                <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((ob.completed.length / ob.total) * 100)}%` }} />
              </div>
            </div>
            <LinkButton href="/admin/onboarding" size="sm" variant={ob.done ? "outline" : "primary"}>
              {ob.done ? "Review setup" : "Continue setup"}
            </LinkButton>
          </CardBody>
        </Card>
      ) : null}
      <div className="space-y-6">
        {SETTINGS_GROUPS.map((g) => {
          const items = visible.filter((s) => s.group === g);
          if (!items.length) return null;
          return (
            <section key={g} aria-labelledby={`g-${g}`}>
              <h2 id={`g-${g}`} className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">
                {g}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((s) => (
                  <Link key={s.key} href={`/admin/settings/${s.key}`} className="group flex items-start justify-between gap-3 rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                        {s.label}
                        {s.access === "sensitive" ? <Badge tone="warning">Owner/admin</Badge> : s.access === "owner" ? <Badge tone="danger">Owner</Badge> : null}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">{s.description}</p>
                    </div>
                    <ChevronRight className="mt-0.5 size-4 shrink-0 text-faint group-hover:text-fg" aria-hidden />
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
