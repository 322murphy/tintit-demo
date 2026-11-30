import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { CheckCircle2 } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, estimates, invoices, jobs, vehicles } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { Card, CardHeader, EmptyState, PageHeader, Badge } from "@/components/ui/primitives";
import { customerName, formatPhone } from "@/lib/utils";
import { formatInTz } from "@/lib/dates";
import { MergeGroupForm } from "./merge-group-form";

export const metadata: Metadata = { title: "Duplicate customers" };

type Row = typeof customers.$inferSelect;

function groupDuplicates(rows: Row[]) {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const r = find(p);
    parent.set(x, r);
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  const reasons = new Map<string, Set<string>>();
  const byKey = new Map<string, string>();
  for (const r of rows) {
    parent.set(r.id, r.id);
    const name = [r.firstName, r.lastName].filter(Boolean).join(" ").trim().toLowerCase();
    const keys: [string, string][] = [];
    if (r.phoneNormalized) keys.push([`phone:${r.phoneNormalized}`, "Same phone"]);
    if (r.email) keys.push([`email:${r.email.trim().toLowerCase()}`, "Same email"]);
    if (name && r.firstName && r.lastName) keys.push([`name:${name}`, "Same name"]);
    else if (!name && r.companyName) keys.push([`company:${r.companyName.trim().toLowerCase()}`, "Same company"]);
    for (const [k, label] of keys) {
      const other = byKey.get(k);
      if (other) {
        union(other, r.id);
        const set = reasons.get(k) ?? new Set<string>();
        set.add(label);
        reasons.set(k, set);
      } else byKey.set(k, r.id);
    }
  }
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const root = find(r.id);
    groups.set(root, [...(groups.get(root) ?? []), r]);
  }
  return Array.from(groups.values())
    .filter((g) => g.length > 1)
    .map((members) => {
      const why = new Set<string>();
      const ids = new Set(members.map((m) => m.id));
      for (const [k, labels] of reasons) {
        const owner = byKey.get(k);
        if (owner && ids.has(owner)) labels.forEach((l) => why.add(l));
      }
      return { members: members.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()), reasons: Array.from(why) };
    })
    .sort((a, b) => b.members.length - a.members.length);
}

export default async function DuplicatesPage() {
  const ctx = await requireStaff(["customers.update", "customers.delete"]);
  const db = await getDb();
  const locs = await scopedLocationIds(ctx);
  const where: SQL[] = [eq(customers.orgId, ctx.orgId), isNull(customers.deletedAt), isNull(customers.mergedIntoId)];
  if (locs) where.push(or(inArray(customers.locationId, locs), isNull(customers.locationId))!);
  const rows = await db.select().from(customers).where(and(...where)).limit(5000);
  const groups = groupDuplicates(rows);
  const ids = groups.flatMap((g) => g.members.map((m) => m.id));
  const count = async (table: typeof jobs | typeof estimates | typeof invoices | typeof vehicles) =>
    ids.length
      ? new Map(
          (await db.select({ id: table.customerId, n: sql<number>`count(*)::int` }).from(table).where(inArray(table.customerId, ids)).groupBy(table.customerId)).map((r) => [r.id as string, r.n]),
        )
      : new Map<string, number>();
  const [jobN, estN, invN, vehN] = await Promise.all([count(jobs), count(estimates), count(invoices), count(vehicles)]);
  const TZ = await orgTimezone(db, ctx.orgId);

  return (
    <>
      <PageHeader
        title="Duplicate customers"
        description="Records that share a phone number, email address or full name. Merging moves every vehicle, estimate, job, invoice, message and note onto the record you keep."
        breadcrumbs={[{ label: "Customers", href: "/admin/customers" }, { label: "Duplicates" }]}
      />
      {groups.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="No likely duplicates" description="Every customer has a unique phone, email and name. New quotes and bookings are matched automatically." />
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {groups.length} group{groups.length === 1 ? "" : "s"} found · {ids.length} records
          </p>
          {groups.map((g) => (
            <Card key={g.members[0].id}>
              <CardHeader
                title={customerName(g.members[0])}
                description={
                  <span className="flex flex-wrap gap-1.5">
                    {g.reasons.map((r) => (
                      <Badge key={r} tone="warning">
                        {r}
                      </Badge>
                    ))}
                  </span>
                }
              />
              <MergeGroupForm
                members={g.members.map((m) => ({
                  id: m.id,
                  name: customerName(m),
                  email: m.email,
                  phone: formatPhone(m.phone),
                  created: formatInTz(m.createdAt, TZ, "date"),
                  source: m.leadSource,
                  stats: `${vehN.get(m.id) ?? 0} vehicles · ${estN.get(m.id) ?? 0} estimates · ${jobN.get(m.id) ?? 0} jobs · ${invN.get(m.id) ?? 0} invoices`,
                }))}
              />
            </Card>
          ))}
          <p className="text-xs text-muted">
            Not a duplicate? Edit one record&apos;s phone or email from its <Link href="/admin/customers" className="underline">profile</Link> and it will drop off this list.
          </p>
        </div>
      )}
    </>
  );
}
