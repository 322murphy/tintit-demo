import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { Bell, AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import { getDb } from "@/lib/db";
import { notifications } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { EmptyState, PageHeader, Pagination, Tabs, pageParam, strParam } from "@/components/ui/primitives";
import { formatInTz, relativeTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { MarkAllReadButton, ToggleReadButton } from "./notification-actions";

export const metadata: Metadata = { title: "Notifications" };
const PAGE_SIZE = 30;

const LEVEL = {
  info: { icon: Info, cls: "text-info bg-info-bg" },
  success: { icon: CheckCircle2, cls: "text-success bg-success-bg" },
  warning: { icon: AlertTriangle, cls: "text-warning bg-warning-bg" },
  critical: { icon: OctagonAlert, cls: "text-danger bg-danger-bg" },
} as const;

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  const params = await searchParams;
  const page = pageParam(params.page);
  const show = strParam(params.show) === "unread" ? "unread" : "all";
  const db = await getDb();
  const mine = or(eq(notifications.userId, ctx.userId), and(isNull(notifications.userId), inArray(notifications.roleKey, [ctx.roleKey])));
  const scope = and(eq(notifications.orgId, ctx.orgId), mine, ctx.locationIds ? or(isNull(notifications.locationId), inArray(notifications.locationId, ctx.locationIds)) : undefined);
  const where = show === "unread" ? and(scope, isNull(notifications.readAt)) : scope;
  const [[counts], rows, TZ] = await Promise.all([
    db.select({ all: sql<number>`count(*)::int`, unread: sql<number>`count(*) filter (where ${notifications.readAt} is null)::int` }).from(notifications).where(scope),
    db
      .select()
      .from(notifications)
      .where(where)
      .orderBy(sql`case when ${notifications.readAt} is null then 0 else 1 end`, desc(notifications.createdAt), asc(notifications.id))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    orgTimezone(db, ctx.orgId),
  ]);

  return (
    <>
      <PageHeader title="Notifications" description={`Alerts for you and the ${ctx.roleName.toLowerCase()} team. ${counts?.unread ?? 0} unread.`} actions={<MarkAllReadButton disabled={!counts?.unread} />} />
      <Tabs
        active={show}
        tabs={[
          { key: "all", label: "All", count: counts?.all ?? 0, href: "/admin/notifications" },
          { key: "unread", label: "Unread", count: counts?.unread ?? 0, href: "/admin/notifications?show=unread" },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState icon={Bell} title={show === "unread" ? "You're all caught up" : "No notifications yet"} description="New leads, deposits, low stock, overdue invoices and other alerts appear here." />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {rows.map((n) => {
            const L = LEVEL[n.level] ?? LEVEL.info;
            const unread = !n.readAt;
            return (
              <li key={n.id} className={cn("flex items-start gap-3 px-4 py-3 sm:px-5", unread && "bg-brand/5")}>
                <span className={cn("mt-0.5 rounded-full p-1.5", L.cls)}>
                  <L.icon className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  {n.link ? (
                    <Link href={n.link} className={cn("block text-sm hover:underline", unread ? "font-semibold text-fg" : "text-fg")}>
                      {n.title}
                    </Link>
                  ) : (
                    <p className={cn("text-sm", unread ? "font-semibold" : "")}>{n.title}</p>
                  )}
                  {n.body ? <p className="mt-0.5 text-sm text-muted">{n.body}</p> : null}
                  <p className="mt-0.5 text-xs text-faint" title={formatInTz(n.createdAt, TZ)}>
                    {relativeTime(n.createdAt)}
                    {n.userId ? " · for you" : n.roleKey ? ` · ${n.roleKey.replace(/_/g, " ")} team` : ""}
                  </p>
                </div>
                <ToggleReadButton id={n.id} read={!unread} />
              </li>
            );
          })}
        </ul>
      )}
      <Pagination path="/admin/notifications" page={page} pageSize={PAGE_SIZE} total={show === "unread" ? (counts?.unread ?? 0) : (counts?.all ?? 0)} params={params} />
    </>
  );
}
