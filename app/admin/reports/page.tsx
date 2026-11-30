import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { BarChart3, Bookmark } from "lucide-react";
import { getDb } from "@/lib/db";
import { savedViews } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardBody, CardHeader, PageHeader, Badge } from "@/components/ui/primitives";
import { REPORTS, REPORT_GROUPS, getReport } from "@/lib/services/reports";
import { relativeTime } from "@/lib/dates";
import { DeleteViewButton } from "./panels";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  const ctx = await requireStaff("reports.view");
  const db = await getDb();
  const views = await db.select().from(savedViews).where(and(eq(savedViews.orgId, ctx.orgId), eq(savedViews.userId, ctx.userId), eq(savedViews.module, "reports"))).orderBy(desc(savedViews.createdAt));
  const available = REPORTS.filter((r) => can(ctx, r.perm));
  const hidden = REPORTS.length - available.length;

  return (
    <>
      <PageHeader title="Reports" description="Every report is calculated from live records with its definition shown alongside the numbers. Filter by date range and location, export CSV, and save views." />
      {views.length ? (
        <Card className="mb-6">
          <CardHeader title="Your saved reports" />
          <ul className="divide-y divide-border">
            {views.map((v) => {
              const [key] = v.query.split("?");
              const def = getReport(key);
              return (
                <li key={v.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <Link href={`/admin/reports/${v.query}`} className="flex min-w-0 items-center gap-2 text-sm hover:underline">
                    <Bookmark className="size-4 shrink-0 text-brand" aria-hidden />
                    <span className="truncate font-medium">{v.name}</span>
                    <span className="truncate text-xs text-muted">· {def?.title ?? key}</span>
                  </Link>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-faint">{relativeTime(v.createdAt)}</span>
                    <DeleteViewButton id={v.id} name={v.name} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
      <div className="space-y-8">
        {REPORT_GROUPS.map((g) => {
          const list = available.filter((r) => r.group === g);
          if (!list.length) return null;
          return (
            <section key={g}>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">{g}</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((r) => (
                  <Link key={r.key} href={`/admin/reports/${r.key}`} className="group block rounded-xl border border-border bg-surface p-4 transition-colors hover:border-brand/50 hover:bg-surface-2">
                    <div className="flex items-start gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/15 text-fg">
                        <BarChart3 className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-fg group-hover:underline">{r.title}</p>
                        <p className="mt-0.5 text-sm text-muted">{r.description}</p>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {hidden ? (
        <Card className="mt-8">
          <CardBody className="flex items-center gap-2 text-sm text-muted">
            <Badge>{hidden}</Badge> more report{hidden === 1 ? "" : "s"} need financial, payment or other permissions your role doesn’t have.
          </CardBody>
        </Card>
      ) : null}
      <p className="mt-8 text-xs text-faint">Operational reporting — not audited financial statements.</p>
    </>
  );
}
