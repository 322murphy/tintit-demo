import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardHeader, DataTable, Badge, EmptyState, Stat, Alert } from "@/components/ui/primitives";
import { recentOptOuts } from "@/lib/services/marketing";
import { formatInTz } from "@/lib/dates";
import { customerName, titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Opt-outs" };

export default async function MarketingOptOutsPage() {
  const ctx = await requireStaff("marketing.view");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const rows = await recentOptOuts(db, ctx.orgId, 100);
  const [c] = await db
    .select({
      emailIn: sql<number>`count(*) filter (where ${customers.marketingEmailOptIn} and not ${customers.emailOptedOut})::int`,
      smsIn: sql<number>`count(*) filter (where ${customers.marketingSmsOptIn} and not ${customers.smsOptedOut})::int`,
      stop: sql<number>`count(*) filter (where ${customers.smsOptedOut})::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(customers)
    .where(and(eq(customers.orgId, ctx.orgId), sql`${customers.deletedAt} is null`));
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Customers" value={c?.total ?? 0} />
        <Stat label="Marketing email opt-in" value={c?.emailIn ?? 0} />
        <Stat label="Marketing SMS opt-in" value={c?.smsIn ?? 0} />
        <Stat label="Replied STOP" value={c?.stop ?? 0} hint="No texts of any kind" />
      </div>
      <Alert tone="info" className="mb-4">
        Opt-outs are honored automatically: SMS STOP replies, email unsubscribe links and staff changes on a customer profile all write a consent record and are applied before every send.
      </Alert>
      <Card>
        <CardHeader title="Recent opt-outs" />
        <DataTable
          className="rounded-none border-0"
          rows={rows}
          rowKey={(r) => r.r.id}
          empty={<EmptyState title="No opt-outs recorded" />}
          columns={[
            { key: "w", header: "When", cell: (r) => <span className="text-xs">{formatInTz(r.r.createdAt, tz)}</span> },
            { key: "c", header: "Customer", cell: (r) => <Link href={`/admin/customers/${r.c.id}`} className="hover:underline">{customerName(r.c)}</Link> },
            { key: "ch", header: "Channel", cell: (r) => <Badge tone={r.r.channel === "sms" ? "info" : "neutral"}>{r.r.channel.toUpperCase()}</Badge> },
            { key: "p", header: "Scope", cell: (r) => (r.r.purpose === "marketing" ? "Marketing only" : "All messages") },
            { key: "s", header: "Source", cell: (r) => <span className="text-xs text-muted">{r.r.source.startsWith("staff:") ? "Staff change" : titleCase(r.r.source)}</span> },
          ]}
        />
      </Card>
    </>
  );
}
