import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { Printer } from "lucide-react";
import { getDb } from "@/lib/db";
import { activities, invoices, jobs, locations, refunds, users, chargebacks } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { invoiceWithItems } from "@/lib/services/billing";
import { orgTimezone } from "@/lib/services/core";
import { paymentProvider } from "@/lib/integrations/payments";
import { Card, CardBody, CardHeader, PageHeader, StatusBadge, Badge, Alert, DefinitionList } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { formatCents, percentLabel } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { customerName, titleCase } from "@/lib/utils";
import { CreditNoteForm, IssueDraftForm, PayLinkForm, RecordPaymentForm, RefundForm, SendInvoiceForm, VoidForm } from "../panels";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [i] = await db.select({ n: invoices.number }).from(invoices).where(eq(invoices.id, id)).limit(1);
  return { title: i ? `Invoice ${i.n}` : "Invoice" };
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("invoices.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const [row] = await db.select({ id: invoices.id, locationId: invoices.locationId }).from(invoices).where(and(eq(invoices.id, id), eq(invoices.orgId, ctx.orgId))).limit(1);
  if (!row || !canAccessLocation(ctx, row.locationId)) notFound();
  const { invoice: inv, items, payments, credits, customer, balanceCents } = await invoiceWithItems(db, ctx.orgId, id);
  const TZ = await orgTimezone(db, ctx.orgId);
  const [loc] = inv.locationId ? await db.select().from(locations).where(eq(locations.id, inv.locationId)).limit(1) : [];
  const [job] = inv.jobId ? await db.select({ id: jobs.id, number: jobs.number, title: jobs.title, status: jobs.status }).from(jobs).where(eq(jobs.id, inv.jobId)).limit(1) : [];
  const refundRows = await db.select({ r: refunds, by: users.name }).from(refunds).leftJoin(users, eq(users.id, refunds.createdBy)).where(eq(refunds.invoiceId, inv.id)).orderBy(desc(refunds.createdAt));
  const paymentIds = payments.map((p) => p.payment.id);
  const allRefunds = paymentIds.length ? await db.select().from(refunds).where(inArray(refunds.paymentId, paymentIds)) : [];
  const disputes = paymentIds.length ? await db.select().from(chargebacks).where(inArray(chargebacks.paymentId, paymentIds)) : [];
  const recorders = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.orgId, ctx.orgId));
  const history = await db.select({ a: activities, by: users.name }).from(activities).leftJoin(users, eq(users.id, activities.userId)).where(and(eq(activities.orgId, ctx.orgId), eq(activities.customerId, inv.customerId))).orderBy(desc(activities.createdAt)).limit(60);
  const relevant = history.filter((h) => h.a.summary.includes(inv.number) || (inv.jobId && h.a.jobId === inv.jobId && h.a.type.startsWith("payment"))).slice(0, 12);

  const open = !["void", "draft", "paid", "refunded"].includes(inv.status);
  const pastDue = open && inv.dueAt && inv.dueAt < new Date() && balanceCents > 0;
  const shownStatus = pastDue && inv.status !== "overdue" ? "overdue" : inv.status;
  const taxRate = loc?.taxRateBps ?? 0;
  const idemKey = `manual:${inv.id}:${randomUUID()}`;
  const stripeOn = paymentProvider() === "stripe";
  const canPay = can(ctx, "payments.create") && open && balanceCents > 0;
  const canUpdate = can(ctx, "invoices.update");

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Invoices", href: "/admin/invoices" }, { label: inv.number }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Invoice {inv.number}
            <StatusBadge status={shownStatus} />
            <Badge>{titleCase(inv.kind)}</Badge>
            {inv.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={
          <>
            <Link href={`/admin/customers/${customer.id}`} className="hover:text-fg hover:underline">
              {customerName(customer)}
            </Link>
            {job ? (
              <>
                {" · "}
                <Link href={`/admin/jobs/${job.id}`} className="hover:text-fg hover:underline">
                  {job.number}
                </Link>
              </>
            ) : null}
            {loc ? ` · ${loc.name}` : ""}
          </>
        }
        actions={
          <>
            {canPay ? (
              <Dialog trigger="Record payment" triggerVariant="primary" title={`Record payment — ${inv.number}`} description={`Balance due ${formatCents(balanceCents)}`}>
                <RecordPaymentForm invoiceId={inv.id} balanceCents={balanceCents} idempotencyKey={idemKey} />
              </Dialog>
            ) : null}
            {canUpdate && open ? (
              <Dialog trigger="Send" title={`Send ${inv.number}`} description="Email and/or text the customer a secure pay link.">
                <SendInvoiceForm invoiceId={inv.id} hasEmail={Boolean(customer.email)} hasPhone={Boolean(customer.phone)} />
              </Dialog>
            ) : null}
            {open ? (
              <Dialog trigger="Pay link" title="Customer pay link">
                <PayLinkForm invoiceId={inv.id} />
              </Dialog>
            ) : null}
            {canUpdate && open && balanceCents > 0 ? (
              <Dialog trigger="Credit note" title="Issue a credit note" description="Reduces the balance without recording cash. Appears on the customer’s statement.">
                <CreditNoteForm invoiceId={inv.id} balanceCents={balanceCents} />
              </Dialog>
            ) : null}
            {can(ctx, "invoices.delete") && inv.status !== "void" && inv.paidCents === 0 ? (
              <Dialog trigger="Void" triggerVariant="ghost" title={`Void ${inv.number}?`}>
                <VoidForm invoiceId={inv.id} number={inv.number} />
              </Dialog>
            ) : null}
            <a href={`/admin/invoices/${inv.id}/print`} target="_blank" rel="noopener" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-sm font-semibold hover:bg-surface-2">
              <Printer className="size-4" aria-hidden /> Print / PDF
            </a>
          </>
        }
      />

      {inv.status === "draft" ? (
        <Alert tone="brand" title="Draft — not yet visible to the customer" className="mb-6">
          {canUpdate ? (
            <div className="mt-3">
              <IssueDraftForm invoiceId={inv.id} />
            </div>
          ) : (
            "Someone with invoice edit access must issue it."
          )}
        </Alert>
      ) : null}
      {inv.status === "void" ? (
        <Alert tone="warning" title="This invoice is void" className="mb-6">
          {inv.voidReason ?? "No reason recorded."} {inv.voidedAt ? `· ${formatInTz(inv.voidedAt, TZ)}` : ""}
        </Alert>
      ) : null}
      {can(ctx, "invoices.delete") && inv.status !== "void" && inv.paidCents > 0 ? (
        <p className="mb-4 text-xs text-muted">Void is unavailable while payments are applied — refund them first.</p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Line items" description={inv.notes ?? undefined} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="border-b border-border bg-surface-2 text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-2 text-left font-medium">Description</th>
                    <th className="px-3 py-2 text-right font-medium">Qty</th>
                    <th className="px-3 py-2 text-right font-medium">Unit</th>
                    <th className="px-5 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-5 py-2.5">
                        {it.description}
                        {!it.taxable ? <span className="ml-2 text-xs text-faint">non-taxable</span> : null}
                      </td>
                      <td className="tabular px-3 py-2.5 text-right">{Number.isInteger(it.quantity) ? it.quantity : it.quantity.toFixed(2)}</td>
                      <td className="tabular px-3 py-2.5 text-right">{formatCents(it.unitPriceCents)}</td>
                      <td className="tabular px-5 py-2.5 text-right">{formatCents(it.totalCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-border px-5 py-4">
              <dl className="ml-auto max-w-xs space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted">Subtotal</dt>
                  <dd className="tabular">{formatCents(inv.subtotalCents)}</dd>
                </div>
                {inv.discountCents ? (
                  <div className="flex justify-between">
                    <dt className="text-muted">Discount</dt>
                    <dd className="tabular">−{formatCents(inv.discountCents)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between">
                  <dt className="text-muted">Tax{taxRate ? ` (${percentLabel(taxRate)})` : ""}</dt>
                  <dd className="tabular">{formatCents(inv.taxCents)}</dd>
                </div>
                <div className="flex justify-between border-t border-border pt-1.5 font-semibold">
                  <dt>Total</dt>
                  <dd className="tabular">{formatCents(inv.totalCents)}</dd>
                </div>
                {inv.paidCents ? (
                  <div className="flex justify-between text-success">
                    <dt>Paid</dt>
                    <dd className="tabular">−{formatCents(inv.paidCents)}</dd>
                  </div>
                ) : null}
                {inv.creditedCents ? (
                  <div className="flex justify-between text-info">
                    <dt>Credits</dt>
                    <dd className="tabular">−{formatCents(inv.creditedCents)}</dd>
                  </div>
                ) : null}
                {inv.refundedCents ? (
                  <div className="flex justify-between text-muted">
                    <dt>Refunded (returned to customer)</dt>
                    <dd className="tabular">{formatCents(inv.refundedCents)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-border pt-1.5 text-base font-semibold">
                  <dt>Balance due</dt>
                  <dd className={pastDue ? "tabular text-danger" : "tabular"}>{formatCents(["void", "draft"].includes(inv.status) ? 0 : balanceCents)}</dd>
                </div>
              </dl>
            </div>
          </Card>

          <Card>
            <CardHeader title="Payments" description="Only verified payments appear here: provider-confirmed (Stripe webhook) or recorded by staff." />
            {payments.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">No payments yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="border-b border-border bg-surface-2 text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-5 py-2 text-left font-medium">Received</th>
                      <th className="px-3 py-2 text-left font-medium">Method · provider</th>
                      <th className="px-3 py-2 text-left font-medium">Reference</th>
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                      <th className="px-3 py-2 text-right font-medium">Applied</th>
                      <th className="px-5 py-2 text-right font-medium" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {payments.map(({ payment: p, alloc }) => {
                      const refunded = allRefunds.filter((r) => r.paymentId === p.id && r.status === "succeeded").reduce((s, r) => s + r.amountCents, 0);
                      const refundable = p.amountCents - refunded;
                      const dispute = disputes.find((d) => d.paymentId === p.id && d.status === "open");
                      return (
                        <tr key={alloc.id}>
                          <td className="px-5 py-2.5">
                            <div className="tabular">{formatInTz(p.receivedAt, TZ)}</div>
                            <div className="text-xs text-faint">by {recorders.find((r) => r.id === p.recordedBy)?.name ?? (p.provider === "manual" ? "staff" : "provider webhook")}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            {titleCase(p.method)} · <span className="text-muted">{p.provider === "sandbox" ? "Sandbox (demo, no money moved)" : titleCase(p.provider)}</span>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-xs text-muted">{p.reference ?? p.providerRef ?? "—"}</td>
                          <td className="px-3 py-2.5">
                            <StatusBadge status={p.status} />
                            {dispute ? <Badge tone="danger" className="ml-1">Disputed</Badge> : null}
                            {refunded ? <div className="mt-0.5 text-xs text-muted">{formatCents(refunded)} refunded</div> : null}
                          </td>
                          <td className="tabular px-3 py-2.5 text-right">
                            {formatCents(alloc.amountCents)}
                            {p.amountCents !== alloc.amountCents ? <div className="text-xs text-faint">of {formatCents(p.amountCents)} paid</div> : null}
                            {p.feeCents ? <div className="text-xs text-faint">fee {formatCents(p.feeCents)}</div> : null}
                          </td>
                          <td className="px-5 py-2.5 text-right">
                            {can(ctx, "payments.approve") && refundable > 0 && ["succeeded", "partially_refunded"].includes(p.status) ? (
                              <Dialog trigger="Refund" triggerSize="xs" triggerVariant="ghost" title="Refund payment" description={`${titleCase(p.method)} payment of ${formatCents(p.amountCents)} · ${formatCents(refundable)} refundable`}>
                                <RefundForm invoiceId={inv.id} paymentId={p.id} refundableCents={refundable} isStripe={p.provider === "stripe"} stripeConfigured={stripeOn} />
                              </Dialog>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {credits.length || refundRows.length ? (
            <Card>
              <CardHeader title="Credits & refunds" />
              <ul className="divide-y divide-border text-sm">
                {credits.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                    <div>
                      <span className="font-mono text-xs">{c.number}</span> <span className="text-muted">· credit note · {c.reason}</span>
                      <div className="text-xs text-faint">{formatInTz(c.createdAt, TZ)}</div>
                    </div>
                    <span className="tabular text-info">−{formatCents(c.amountCents)}</span>
                  </li>
                ))}
                {refundRows.map(({ r, by }) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                    <div>
                      Refund <StatusBadge status={r.status} /> <span className="text-muted">· {r.reason}</span>
                      <div className="text-xs text-faint">
                        {formatInTz(r.createdAt, TZ)} · {by ?? "system"}
                        {r.providerRef ? ` · ${r.providerRef}` : ""}
                      </div>
                    </div>
                    <span className="tabular">{formatCents(r.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Bill to", value: <Link href={`/admin/customers/${customer.id}`} className="hover:underline">{customerName(customer)}</Link> },
                  { label: "Contact", value: [customer.email, customer.phone].filter(Boolean).join(" · ") || "—" },
                  { label: "Issued", value: inv.issuedAt ? formatInTz(inv.issuedAt, TZ, "date") : "Not issued" },
                  { label: "Due", value: inv.dueAt ? <span className={pastDue ? "text-danger" : undefined}>{formatInTz(inv.dueAt, TZ, "date")}</span> : "—" },
                  { label: "Last sent", value: inv.sentAt ? formatInTz(inv.sentAt, TZ) : "Not sent" },
                  { label: "PO number", value: inv.poNumber ?? "—" },
                  { label: "Job", value: job ? <Link href={`/admin/jobs/${job.id}`} className="hover:underline">{job.number} · {titleCase(job.status)}</Link> : "—" },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="History" description="Invoice-related activity" />
            <CardBody>
              {relevant.length ? (
                <ol className="space-y-3">
                  {relevant.map(({ a, by }) => (
                    <li key={a.id} className="text-sm">
                      <p className="text-fg">{a.summary}</p>
                      <p className="text-xs text-faint">
                        {formatInTz(a.createdAt, TZ)} · {by ?? "System"}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted">No activity recorded yet.</p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
