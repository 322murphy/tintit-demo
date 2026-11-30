import "server-only";
import { and, eq, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Db, DbOrTx } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { audit } from "./core";

/**
 * Demo records are flagged is_sample. Removing them deletes every sample
 * customer and everything that hangs off those customers (estimates, jobs,
 * invoices, payments, warranties, messages…), plus sample inventory,
 * suppliers, expenses, tasks and website samples — in one transaction, in
 * foreign-key-safe order. Staff accounts, locations, the catalog (films,
 * services, prices) and settings are kept.
 */

const countOf = async (db: DbOrTx, table: PgTable, where: SQL | undefined) => {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(table).where(where);
  return r?.n ?? 0;
};

export async function sampleCounts(db: DbOrTx, orgId: string) {
  const removed: { label: string; count: number }[] = [
    { label: "Customers", count: await countOf(db, t.customers, and(eq(t.customers.orgId, orgId), eq(t.customers.isSample, true))) },
    { label: "Leads", count: await countOf(db, t.leads, and(eq(t.leads.orgId, orgId), eq(t.leads.isSample, true))) },
    { label: "Vehicles", count: await countOf(db, t.vehicles, and(eq(t.vehicles.orgId, orgId), eq(t.vehicles.isSample, true))) },
    { label: "Properties", count: await countOf(db, t.properties, and(eq(t.properties.orgId, orgId), eq(t.properties.isSample, true))) },
    { label: "Estimates", count: await countOf(db, t.estimates, and(eq(t.estimates.orgId, orgId), eq(t.estimates.isSample, true))) },
    { label: "Appointments", count: await countOf(db, t.appointments, and(eq(t.appointments.orgId, orgId), eq(t.appointments.isSample, true))) },
    { label: "Jobs", count: await countOf(db, t.jobs, and(eq(t.jobs.orgId, orgId), eq(t.jobs.isSample, true))) },
    { label: "Invoices", count: await countOf(db, t.invoices, and(eq(t.invoices.orgId, orgId), eq(t.invoices.isSample, true))) },
    { label: "Payments", count: await countOf(db, t.payments, and(eq(t.payments.orgId, orgId), eq(t.payments.isSample, true))) },
    { label: "Warranties", count: await countOf(db, t.warranties, and(eq(t.warranties.orgId, orgId), eq(t.warranties.isSample, true))) },
    { label: "Fleet & dealer accounts", count: await countOf(db, t.fleetAccounts, and(eq(t.fleetAccounts.orgId, orgId), eq(t.fleetAccounts.isSample, true))) },
    { label: "Customer & partner logins", count: await countOf(db, t.users, and(eq(t.users.orgId, orgId), eq(t.users.isSample, true), ne(t.users.kind, "staff"))) },
    { label: "Suppliers", count: await countOf(db, t.suppliers, and(eq(t.suppliers.orgId, orgId), eq(t.suppliers.isSample, true))) },
    { label: "Inventory items", count: await countOf(db, t.inventoryItems, and(eq(t.inventoryItems.orgId, orgId), eq(t.inventoryItems.isSample, true))) },
    { label: "Film rolls", count: await countOf(db, t.filmRolls, and(eq(t.filmRolls.orgId, orgId), eq(t.filmRolls.isSample, true))) },
    { label: "Purchase orders", count: await countOf(db, t.purchaseOrders, and(eq(t.purchaseOrders.orgId, orgId), eq(t.purchaseOrders.isSample, true))) },
    { label: "Expenses", count: await countOf(db, t.expenses, and(eq(t.expenses.orgId, orgId), eq(t.expenses.isSample, true))) },
    { label: "Tasks", count: await countOf(db, t.tasks, and(eq(t.tasks.orgId, orgId), eq(t.tasks.isSample, true))) },
    { label: "Website testimonials", count: await countOf(db, t.testimonials, and(eq(t.testimonials.orgId, orgId), eq(t.testimonials.isSample, true))) },
    { label: "Gallery items", count: await countOf(db, t.galleryItems, and(eq(t.galleryItems.orgId, orgId), eq(t.galleryItems.isSample, true))) },
    { label: "Blog posts", count: await countOf(db, t.blogPosts, and(eq(t.blogPosts.orgId, orgId), eq(t.blogPosts.isSample, true))) },
  ];
  const kept: { label: string; count: number }[] = [
    { label: "Staff accounts (sample)", count: await countOf(db, t.users, and(eq(t.users.orgId, orgId), eq(t.users.isSample, true), eq(t.users.kind, "staff"))) },
    { label: "Locations (sample)", count: await countOf(db, t.locations, and(eq(t.locations.orgId, orgId), eq(t.locations.isSample, true))) },
    { label: "Film products (sample)", count: await countOf(db, t.filmProducts, and(eq(t.filmProducts.orgId, orgId), eq(t.filmProducts.isSample, true))) },
    { label: "Film manufacturers (sample)", count: await countOf(db, t.filmManufacturers, and(eq(t.filmManufacturers.orgId, orgId), eq(t.filmManufacturers.isSample, true))) },
  ];
  return { removed, kept, total: removed.reduce((s, r) => s + r.count, 0) };
}

type IdRow = { id: string };
const ids = (rows: IdRow[]) => rows.map((r) => r.id);
/** inArray that is safe for empty lists. */
const within = (col: PgColumn, list: string[]) => (list.length ? inArray(col, list) : sql`false`);

export async function purgeSampleData(db: Db, input: { orgId: string; userId: string }) {
  const { orgId } = input;
  return db.transaction(async (tx) => {
    const removed: Record<string, number> = {};
    const del = async (label: string, table: PgTable, where: SQL) => {
      const rows = (await tx.delete(table).where(where).returning()) as unknown[];
      removed[label] = (removed[label] ?? 0) + rows.length;
    };

    /* Resolve the sample graph. */
    const custIds = ids(await tx.select({ id: t.customers.id }).from(t.customers).where(and(eq(t.customers.orgId, orgId), eq(t.customers.isSample, true))));
    const fleetIds = ids(await tx.select({ id: t.fleetAccounts.id }).from(t.fleetAccounts).where(and(eq(t.fleetAccounts.orgId, orgId), eq(t.fleetAccounts.isSample, true))));
    const byCustomer = <C extends PgColumn>(sampleCol: C, customerCol: PgColumn) => or(eq(sampleCol, true), within(customerCol, custIds))!;

    const jobIds = ids(await tx.select({ id: t.jobs.id }).from(t.jobs).where(and(eq(t.jobs.orgId, orgId), byCustomer(t.jobs.isSample, t.jobs.customerId))));
    const estIds = ids(await tx.select({ id: t.estimates.id }).from(t.estimates).where(and(eq(t.estimates.orgId, orgId), byCustomer(t.estimates.isSample, t.estimates.customerId))));
    const invIds = ids(
      await tx
        .select({ id: t.invoices.id })
        .from(t.invoices)
        .where(and(eq(t.invoices.orgId, orgId), or(byCustomer(t.invoices.isSample, t.invoices.customerId), within(t.invoices.jobId, jobIds), within(t.invoices.estimateId, estIds)))),
    );
    const payIds = ids(await tx.select({ id: t.payments.id }).from(t.payments).where(and(eq(t.payments.orgId, orgId), byCustomer(t.payments.isSample, t.payments.customerId))));
    const apptIds = ids(
      await tx
        .select({ id: t.appointments.id })
        .from(t.appointments)
        .where(and(eq(t.appointments.orgId, orgId), or(byCustomer(t.appointments.isSample, t.appointments.customerId), within(t.appointments.estimateId, estIds)))),
    );
    const warIds = ids(await tx.select({ id: t.warranties.id }).from(t.warranties).where(and(eq(t.warranties.orgId, orgId), or(byCustomer(t.warranties.isSample, t.warranties.customerId), within(t.warranties.jobId, jobIds)))));
    const claimIds = ids(await tx.select({ id: t.warrantyClaims.id }).from(t.warrantyClaims).where(and(eq(t.warrantyClaims.orgId, orgId), or(within(t.warrantyClaims.customerId, custIds), within(t.warrantyClaims.warrantyId, warIds)))));
    const leadIds = ids(await tx.select({ id: t.leads.id }).from(t.leads).where(and(eq(t.leads.orgId, orgId), byCustomer(t.leads.isSample, t.leads.customerId))));
    const vehIds = ids(
      await tx
        .select({ id: t.vehicles.id })
        .from(t.vehicles)
        .where(and(eq(t.vehicles.orgId, orgId), or(byCustomer(t.vehicles.isSample, t.vehicles.customerId), within(t.vehicles.fleetAccountId, fleetIds)))),
    );
    const propIds = ids(await tx.select({ id: t.properties.id }).from(t.properties).where(and(eq(t.properties.orgId, orgId), byCustomer(t.properties.isSample, t.properties.customerId))));
    const convIds = ids(
      await tx
        .select({ id: t.conversations.id })
        .from(t.conversations)
        .where(and(eq(t.conversations.orgId, orgId), or(within(t.conversations.customerId, custIds), within(t.conversations.leadId, leadIds), within(t.conversations.jobId, jobIds)))),
    );
    const userIds = ids(
      await tx
        .select({ id: t.users.id })
        .from(t.users)
        .where(
          and(
            eq(t.users.orgId, orgId),
            ne(t.users.kind, "staff"),
            ne(t.users.id, input.userId),
            or(eq(t.users.isSample, true), within(t.users.customerId, custIds), within(t.users.fleetAccountId, fleetIds)),
          ),
        ),
    );

    /* Pending automation steps for these customers would fail later — cancel them. */
    if (custIds.length) {
      await tx
        .update(t.backgroundJobs)
        .set({ status: "cancelled", finishedAt: new Date(), lastError: "Sample data removed" })
        .where(and(eq(t.backgroundJobs.orgId, orgId), eq(t.backgroundJobs.status, "queued"), inArray(sql`${t.backgroundJobs.payload}->'eventPayload'->>'customerId'`, custIds)));
    }

    /* Marketing & reputation. */
    await del("Campaign recipients", t.campaignRecipients, within(t.campaignRecipients.customerId, custIds));
    await del("Referrals", t.referrals, and(eq(t.referrals.orgId, orgId), or(within(t.referrals.referrerCustomerId, custIds), within(t.referrals.referredCustomerId, custIds), within(t.referrals.referredLeadId, leadIds)))!);
    await del("Testimonials", t.testimonials, and(eq(t.testimonials.orgId, orgId), or(eq(t.testimonials.isSample, true), within(t.testimonials.customerId, custIds), within(t.testimonials.jobId, jobIds)))!);
    await del("Feedback", t.feedback, and(eq(t.feedback.orgId, orgId), or(within(t.feedback.customerId, custIds), within(t.feedback.jobId, jobIds)))!);
    await del("Review invitations", t.reviewInvitations, and(eq(t.reviewInvitations.orgId, orgId), or(within(t.reviewInvitations.customerId, custIds), within(t.reviewInvitations.jobId, jobIds)))!);
    await del("Consent records", t.consentRecords, within(t.consentRecords.customerId, custIds));

    /* Conversations (messages cascade) and access links. */
    await del("Conversations", t.conversations, within(t.conversations.id, convIds));
    await del("Access links", t.accessTokens, or(within(t.accessTokens.customerId, custIds), within(t.accessTokens.userId, userIds))!);

    /* Money: allocations/refunds before payments; invoice children before invoices. */
    await del("Payment allocations", t.paymentAllocations, or(within(t.paymentAllocations.paymentId, payIds), within(t.paymentAllocations.invoiceId, invIds))!);
    await del("Refunds", t.refunds, or(within(t.refunds.paymentId, payIds), within(t.refunds.invoiceId, invIds))!);
    await del("Chargebacks", t.chargebacks, within(t.chargebacks.paymentId, payIds));
    await del("Checkout sessions", t.checkoutSessions, within(t.checkoutSessions.invoiceId, invIds));
    await del("Credit notes", t.creditNotes, or(within(t.creditNotes.customerId, custIds), within(t.creditNotes.invoiceId, invIds))!);
    await del("Commission records", t.commissionRecords, or(within(t.commissionRecords.jobId, jobIds), within(t.commissionRecords.invoiceId, invIds))!);
    await del("Accounting sync rows", t.accountingSync, and(eq(t.accountingSync.orgId, orgId), within(t.accountingSync.entityId, [...invIds, ...payIds]))!);
    await del("Payments", t.payments, within(t.payments.id, payIds));

    /* Warranties (claims + events) before invoices and jobs. */
    await tx.update(t.warrantyClaims).set({ replacementJobId: null }).where(and(eq(t.warrantyClaims.orgId, orgId), within(t.warrantyClaims.replacementJobId, jobIds)));
    await del("Warranty claim events", t.warrantyClaimEvents, within(t.warrantyClaimEvents.claimId, claimIds));
    await del("Warranty claims", t.warrantyClaims, within(t.warrantyClaims.id, claimIds));
    await del("Warranties", t.warranties, within(t.warranties.id, warIds));

    await tx.update(t.invoiceItems).set({ jobId: null }).where(within(t.invoiceItems.jobId, jobIds));
    await del("Invoice items", t.invoiceItems, within(t.invoiceItems.invoiceId, invIds));
    await del("Invoices", t.invoices, within(t.invoices.id, invIds));

    /* Jobs and their children. */
    await tx.update(t.expenses).set({ jobId: null }).where(and(eq(t.expenses.orgId, orgId), eq(t.expenses.isSample, false), within(t.expenses.jobId, jobIds)));
    await del("Expenses", t.expenses, and(eq(t.expenses.orgId, orgId), or(eq(t.expenses.isSample, true), within(t.expenses.jobId, jobIds)))!);
    await del("Inventory transactions (jobs)", t.inventoryTransactions, within(t.inventoryTransactions.jobId, jobIds));
    await del("Material reservations", t.materialReservations, within(t.materialReservations.jobId, jobIds));
    await del("Time entries", t.timeEntries, within(t.timeEntries.jobId, jobIds));
    const inspIds = ids(await tx.select({ id: t.inspections.id }).from(t.inspections).where(within(t.inspections.jobId, jobIds)));
    await del("Inspection items", t.inspectionItems, within(t.inspectionItems.inspectionId, inspIds));
    await del("Inspections", t.inspections, within(t.inspections.id, inspIds));
    await del("Change orders", t.changeOrders, within(t.changeOrders.jobId, jobIds));
    await del("Job status history", t.jobStatusHistory, within(t.jobStatusHistory.jobId, jobIds));
    await del("Job items", t.jobItems, within(t.jobItems.jobId, jobIds));
    const assigned = await tx.delete(t.jobAssignments).where(within(t.jobAssignments.jobId, jobIds)).returning({ jobId: t.jobAssignments.jobId });
    removed["Job assignments"] = assigned.length;
    await del("Jobs", t.jobs, within(t.jobs.id, jobIds));

    await del("Appointments", t.appointments, within(t.appointments.id, apptIds));
    await del("Waitlist entries", t.waitlistEntries, within(t.waitlistEntries.customerId, custIds));

    /* Estimates: approvals, items, options, versions, then estimates. */
    await del("Estimate approvals", t.estimateApprovals, within(t.estimateApprovals.estimateId, estIds));
    await del("Estimate items", t.estimateItems, within(t.estimateItems.estimateId, estIds));
    await del("Estimate options", t.estimateOptions, within(t.estimateOptions.estimateId, estIds));
    await del("Estimate versions", t.estimateVersions, within(t.estimateVersions.estimateId, estIds));
    await del("Estimates", t.estimates, within(t.estimates.id, estIds));

    await del(
      "Activities",
      t.activities,
      and(eq(t.activities.orgId, orgId), or(within(t.activities.customerId, custIds), within(t.activities.leadId, leadIds), within(t.activities.estimateId, estIds), within(t.activities.jobId, jobIds)))!,
    );
    await del("Leads", t.leads, within(t.leads.id, leadIds));
    await del("Vehicles", t.vehicles, within(t.vehicles.id, vehIds));
    await del("Property windows", t.propertyWindows, within(t.propertyWindows.propertyId, propIds));
    await del("Properties", t.properties, within(t.properties.id, propIds));

    /* Customer & partner logins (never staff, never the signed-in user). */
    if (userIds.length) {
      await tx.update(t.auditLogs).set({ userId: null }).where(inArray(t.auditLogs.userId, userIds));
      await tx.update(t.activities).set({ userId: null }).where(inArray(t.activities.userId, userIds));
      await tx.update(t.messages).set({ sentBy: null }).where(inArray(t.messages.sentBy, userIds));
      await tx.delete(t.notifications).where(inArray(t.notifications.userId, userIds));
      await tx.delete(t.savedViews).where(inArray(t.savedViews.userId, userIds));
    }
    await del("Customer & partner logins", t.users, within(t.users.id, userIds));

    /* Customers (unlink survivors first). */
    if (custIds.length) {
      await tx.update(t.customers).set({ referredByCustomerId: null }).where(and(eq(t.customers.orgId, orgId), eq(t.customers.isSample, false), inArray(t.customers.referredByCustomerId, custIds)));
      await tx.update(t.customers).set({ mergedIntoId: null }).where(and(eq(t.customers.orgId, orgId), eq(t.customers.isSample, false), inArray(t.customers.mergedIntoId, custIds)));
    }
    await del("Customers", t.customers, within(t.customers.id, custIds));

    /* Fleet & dealer accounts. */
    if (fleetIds.length) {
      await tx.update(t.customers).set({ fleetAccountId: null }).where(inArray(t.customers.fleetAccountId, fleetIds));
      await tx.update(t.users).set({ fleetAccountId: null }).where(inArray(t.users.fleetAccountId, fleetIds));
      await tx.update(t.estimates).set({ fleetAccountId: null }).where(inArray(t.estimates.fleetAccountId, fleetIds));
      await tx.update(t.jobs).set({ fleetAccountId: null }).where(inArray(t.jobs.fleetAccountId, fleetIds));
      await tx.update(t.invoices).set({ fleetAccountId: null }).where(inArray(t.invoices.fleetAccountId, fleetIds));
      await tx.delete(t.fleetPriceOverrides).where(inArray(t.fleetPriceOverrides.fleetAccountId, fleetIds));
    }
    await del("Fleet & dealer accounts", t.fleetAccounts, within(t.fleetAccounts.id, fleetIds));

    /* Inventory: rolls + their transactions, POs, items, suppliers. */
    const supplierIds = ids(await tx.select({ id: t.suppliers.id }).from(t.suppliers).where(and(eq(t.suppliers.orgId, orgId), eq(t.suppliers.isSample, true))));
    const itemIds = ids(await tx.select({ id: t.inventoryItems.id }).from(t.inventoryItems).where(and(eq(t.inventoryItems.orgId, orgId), eq(t.inventoryItems.isSample, true))));
    const rollIds = ids(await tx.select({ id: t.filmRolls.id }).from(t.filmRolls).where(and(eq(t.filmRolls.orgId, orgId), or(eq(t.filmRolls.isSample, true), within(t.filmRolls.itemId, itemIds)))));
    const poIds = ids(
      await tx
        .select({ id: t.purchaseOrders.id })
        .from(t.purchaseOrders)
        .where(and(eq(t.purchaseOrders.orgId, orgId), or(eq(t.purchaseOrders.isSample, true), within(t.purchaseOrders.supplierId, supplierIds)))),
    );
    await del("Inventory transactions", t.inventoryTransactions, and(eq(t.inventoryTransactions.orgId, orgId), or(within(t.inventoryTransactions.rollId, rollIds), within(t.inventoryTransactions.itemId, itemIds)))!);
    await del("Material reservations", t.materialReservations, and(eq(t.materialReservations.orgId, orgId), or(within(t.materialReservations.rollId, rollIds), within(t.materialReservations.itemId, itemIds)))!);
    await del("Receiving records", t.receivingRecords, within(t.receivingRecords.purchaseOrderId, poIds));
    await del("Purchase order items", t.purchaseOrderItems, or(within(t.purchaseOrderItems.purchaseOrderId, poIds), within(t.purchaseOrderItems.itemId, itemIds))!);
    await del("Purchase orders", t.purchaseOrders, within(t.purchaseOrders.id, poIds));
    await del("Film rolls", t.filmRolls, within(t.filmRolls.id, rollIds));
    await del("Inventory items", t.inventoryItems, within(t.inventoryItems.id, itemIds));
    if (supplierIds.length) {
      await tx.update(t.filmProducts).set({ supplierId: null }).where(inArray(t.filmProducts.supplierId, supplierIds));
      await tx.update(t.inventoryItems).set({ supplierId: null }).where(inArray(t.inventoryItems.supplierId, supplierIds));
      await tx.update(t.filmRolls).set({ supplierId: null }).where(inArray(t.filmRolls.supplierId, supplierIds));
    }
    await del("Suppliers", t.suppliers, within(t.suppliers.id, supplierIds));

    /* Tasks and website samples. */
    await del("Tasks", t.tasks, and(eq(t.tasks.orgId, orgId), eq(t.tasks.isSample, true))!);
    await del("Gallery items", t.galleryItems, and(eq(t.galleryItems.orgId, orgId), eq(t.galleryItems.isSample, true))!);
    await del("Blog posts", t.blogPosts, and(eq(t.blogPosts.orgId, orgId), eq(t.blogPosts.isSample, true))!);

    const nonZero = Object.fromEntries(Object.entries(removed).filter(([, n]) => n > 0));
    const total = Object.values(nonZero).reduce((s, n) => s + n, 0);
    await audit(tx, { orgId, userId: input.userId, action: "sample_data.purge", entityType: "organization", entityId: orgId, summary: `Removed ${total} sample records`, after: nonZero });
    return { removed: nonZero, total };
  });
}
