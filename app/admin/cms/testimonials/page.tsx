import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, testimonials } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardHeader, DataTable, Badge, EmptyState, Alert, StatusBadge } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { TestimonialForm } from "@/components/cms/forms";
import { customerName, titleCase } from "@/lib/utils";
import { relativeTime } from "@/lib/dates";
import { deleteTestimonial, setTestimonialStatus } from "../actions";

export const metadata: Metadata = { title: "Testimonials" };

export default async function CmsTestimonialsPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const rows = await db
    .select({ t: testimonials, c: { id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName } })
    .from(testimonials)
    .leftJoin(customers, eq(customers.id, testimonials.customerId))
    .where(eq(testimonials.orgId, ctx.orgId))
    .orderBy(asc(testimonials.status), desc(testimonials.createdAt));
  const custs = can(ctx, "cms.create")
    ? await db.select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName }).from(customers).where(and(eq(customers.orgId, ctx.orgId), isNull(customers.deletedAt))).orderBy(asc(customers.lastName), asc(customers.firstName)).limit(500)
    : [];
  const approver = can(ctx, "cms.approve");
  return (
    <div className="space-y-4">
      <Alert tone="danger" title="Never publish fabricated reviews.">
        Only real customer words, with permission, linked to the customer or the public review. Sample testimonials are labeled and should be hidden or removed before launch. Reputation → Feedback can turn permitted feedback into a pending testimonial.
      </Alert>
      <Card>
        <CardHeader
          title="Testimonials"
          description={`${rows.filter((r) => r.t.status === "approved").length} approved · ${rows.filter((r) => r.t.status === "pending").length} pending`}
          actions={
            can(ctx, "cms.create") ? (
              <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add testimonial</>} title="Add a testimonial" triggerVariant="primary" size="lg">
                <TestimonialForm customers={custs.map((c) => ({ id: c.id, name: customerName(c) }))} />
              </Dialog>
            ) : null
          }
        />
        <DataTable
          className="rounded-none border-0"
          rows={rows}
          rowKey={(r) => r.t.id}
          empty={<EmptyState title="No testimonials yet" description="Add reviews customers have given you, or publish permitted feedback from the Reputation module." />}
          columns={[
            {
              key: "b",
              header: "Testimonial",
              cell: (r) => (
                <div className="max-w-xl">
                  <p className="text-sm">“{r.t.body}”</p>
                  <p className="mt-1 text-xs text-muted">
                    — {r.t.authorName}
                    {r.t.rating ? ` · ${"★".repeat(r.t.rating)}` : ""} · {relativeTime(r.t.createdAt)}
                  </p>
                </div>
              ),
            },
            {
              key: "src",
              header: "Source",
              cell: (r) => (
                <div className="text-xs">
                  <p>{titleCase(r.t.source)}</p>
                  {r.t.sourceUrl ? (
                    <a href={r.t.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-muted underline">
                      Source link
                    </a>
                  ) : null}
                  {r.c?.id ? (
                    <Link href={`/admin/customers/${r.c.id}`} className="block text-muted underline">
                      {customerName(r.c)}
                    </Link>
                  ) : null}
                </div>
              ),
            },
            {
              key: "s",
              header: "Status",
              cell: (r) => (
                <span className="flex flex-wrap gap-1">
                  <StatusBadge status={r.t.status} label={r.t.status === "hidden" ? "Hidden" : undefined} />
                  {r.t.isVerified ? <Badge tone="success">Verified</Badge> : <Badge>Unverified</Badge>}
                  {r.t.isSample ? <Badge tone="warning">Sample</Badge> : null}
                </span>
              ),
            },
            {
              key: "a",
              header: "",
              className: "text-right",
              cell: (r) => (
                <span className="flex flex-wrap justify-end gap-1.5">
                  {approver && r.t.status !== "approved" ? (
                    <ActionButton action={setTestimonialStatus} fields={{ id: r.t.id, status: "approved" }} variant="success" confirm={r.t.isSample ? "This is a SAMPLE testimonial, not a real review. Approving it shows it publicly (labeled as a sample). Continue?" : undefined}>
                      Approve
                    </ActionButton>
                  ) : null}
                  {approver && r.t.status !== "hidden" ? (
                    <ActionButton action={setTestimonialStatus} fields={{ id: r.t.id, status: "hidden" }} variant="outline">
                      Hide
                    </ActionButton>
                  ) : null}
                  {can(ctx, "cms.delete") ? (
                    <ActionButton action={deleteTestimonial} fields={{ id: r.t.id }} variant="ghost" confirm="Delete this testimonial permanently?">
                      Delete
                    </ActionButton>
                  ) : null}
                </span>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
