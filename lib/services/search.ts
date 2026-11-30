import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { DbOrTx } from "@/lib/db";
import { customers, estimates, fleetAccounts, invoices, jobs, leads, vehicles, warranties } from "@/lib/db/schema";
import type { Permission } from "@/lib/auth/permissions";
import { customerName, formatPhone, titleCase, vehicleLabel } from "@/lib/utils";
import { formatCents } from "@/lib/money";

export type SearchHit = { id: string; title: string; subtitle: string; href: string; status?: string; meta?: string };
export type SearchGroup = { key: string; label: string; viewAll: string; hits: SearchHit[] };

type Scope = { orgId: string; locationIds: string[] | null; allowed: (p: Permission) => boolean };

const LIMIT = 8;

/**
 * Org-scoped, permission-aware global search. Only modules the caller can
 * view are queried; location-bound records respect the caller's locations.
 */
export async function globalSearch(db: DbOrTx, s: Scope, raw: string): Promise<SearchGroup[]> {
  const q = raw.trim().slice(0, 100);
  if (q.length < 2) return [];
  const like = `%${q}%`;
  const digits = q.replace(/\D/g, "");
  const locOr = (col: AnyPgColumn) => (s.locationIds ? or(isNull(col), inArray(col, s.locationIds)) : undefined);
  const custName = sql`(coalesce(${customers.firstName}, '') || ' ' || coalesce(${customers.lastName}, ''))`;
  const custMatch = (): SQL => or(ilike(customers.firstName, like), ilike(customers.lastName, like), ilike(customers.companyName, like), sql`${custName} ilike ${like}`)!;

  const tasks: Promise<SearchGroup | null>[] = [];

  if (s.allowed("customers.view")) {
    tasks.push(
      db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.orgId, s.orgId),
            isNull(customers.deletedAt),
            locOr(customers.locationId),
            or(custMatch(), ilike(customers.email, like), ilike(customers.phone, like), digits.length >= 3 ? ilike(customers.phoneNormalized, `%${digits}%`) : undefined),
          ),
        )
        .orderBy(desc(customers.updatedAt))
        .limit(LIMIT)
        .then((rows) => ({
          key: "customers",
          label: "Customers",
          viewAll: `/admin/customers?q=${encodeURIComponent(q)}`,
          hits: rows.map((c) => ({ id: c.id, title: customerName(c), subtitle: [c.email, formatPhone(c.phone)].filter(Boolean).join(" · ") || titleCase(c.type), href: `/admin/customers/${c.id}`, meta: titleCase(c.type) })),
        })),
    );
    tasks.push(
      db
        .select({ v: vehicles, c: customers, fleet: fleetAccounts.name })
        .from(vehicles)
        .leftJoin(customers, eq(customers.id, vehicles.customerId))
        .leftJoin(fleetAccounts, eq(fleetAccounts.id, vehicles.fleetAccountId))
        .where(
          and(
            eq(vehicles.orgId, s.orgId),
            s.locationIds ? or(isNull(customers.locationId), inArray(customers.locationId, s.locationIds)) : undefined,
            or(
              ilike(vehicles.vin, like),
              ilike(vehicles.plate, like),
              ilike(vehicles.make, like),
              ilike(vehicles.model, like),
              ilike(vehicles.unitNumber, like),
              sql`(coalesce(${vehicles.year}::text, '') || ' ' || ${vehicles.make} || ' ' || ${vehicles.model}) ilike ${like}`,
            ),
          ),
        )
        .orderBy(desc(vehicles.createdAt))
        .limit(LIMIT)
        .then((rows) => ({
          key: "vehicles",
          label: "Vehicles",
          viewAll: `/admin/vehicles?q=${encodeURIComponent(q)}`,
          hits: rows.map((r) => ({ id: r.v.id, title: vehicleLabel(r.v), subtitle: [r.c ? customerName(r.c) : null, r.fleet, r.v.vin, r.v.plate, r.v.unitNumber ? `Unit ${r.v.unitNumber}` : null].filter(Boolean).join(" · "), href: `/admin/vehicles/${r.v.id}` })),
        })),
    );
  }

  if (s.allowed("leads.view")) {
    tasks.push(
      db
        .select({ l: leads, c: customers })
        .from(leads)
        .leftJoin(customers, eq(customers.id, leads.customerId))
        .where(and(eq(leads.orgId, s.orgId), locOr(leads.locationId), or(ilike(leads.title, like), ilike(leads.campaign, like), custMatch(), ilike(customers.email, like))))
        .orderBy(desc(leads.createdAt))
        .limit(LIMIT)
        .then((rows) => ({
          key: "leads",
          label: "Leads",
          viewAll: `/admin/leads?q=${encodeURIComponent(q)}`,
          hits: rows.map((r) => ({ id: r.l.id, title: r.l.title, subtitle: [r.c ? customerName(r.c) : null, titleCase(r.l.stageKey), r.l.valueCents ? formatCents(r.l.valueCents) : null].filter(Boolean).join(" · "), href: `/admin/leads/${r.l.id}`, status: r.l.status })),
        })),
    );
  }

  if (s.allowed("estimates.view")) {
    tasks.push(
      db
        .select({ e: estimates, c: customers })
        .from(estimates)
        .innerJoin(customers, eq(customers.id, estimates.customerId))
        .where(and(eq(estimates.orgId, s.orgId), locOr(estimates.locationId), or(ilike(estimates.number, like), ilike(estimates.title, like), custMatch())))
        .orderBy(desc(estimates.createdAt))
        .limit(LIMIT)
        .then((rows) => ({
          key: "estimates",
          label: "Estimates",
          viewAll: `/admin/estimates?q=${encodeURIComponent(q)}`,
          hits: rows.map((r) => ({ id: r.e.id, title: `${r.e.number} — ${r.e.title}`, subtitle: `${customerName(r.c)} · ${formatCents(r.e.totalCents)}`, href: `/admin/estimates/${r.e.id}`, status: r.e.status })),
        })),
    );
  }

  if (s.allowed("jobs.view")) {
    tasks.push(
      db
        .select({ j: jobs, c: customers })
        .from(jobs)
        .innerJoin(customers, eq(customers.id, jobs.customerId))
        .where(and(eq(jobs.orgId, s.orgId), s.locationIds ? inArray(jobs.locationId, s.locationIds) : undefined, or(ilike(jobs.number, like), ilike(jobs.title, like), ilike(jobs.poNumber, like), custMatch())))
        .orderBy(desc(jobs.createdAt))
        .limit(LIMIT)
        .then((rows) => ({
          key: "jobs",
          label: "Jobs",
          viewAll: `/admin/jobs?q=${encodeURIComponent(q)}`,
          hits: rows.map((r) => ({ id: r.j.id, title: `${r.j.number} — ${r.j.title}`, subtitle: customerName(r.c), href: `/admin/jobs/${r.j.id}`, status: r.j.status })),
        })),
    );
  }

  if (s.allowed("invoices.view")) {
    tasks.push(
      db
        .select({ i: invoices, c: customers })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(and(eq(invoices.orgId, s.orgId), locOr(invoices.locationId), or(ilike(invoices.number, like), ilike(invoices.poNumber, like), custMatch())))
        .orderBy(desc(invoices.createdAt))
        .limit(LIMIT)
        .then((rows) => ({
          key: "invoices",
          label: "Invoices",
          viewAll: `/admin/invoices?q=${encodeURIComponent(q)}`,
          hits: rows.map((r) => ({ id: r.i.id, title: r.i.number, subtitle: `${customerName(r.c)} · ${formatCents(r.i.totalCents)} · balance ${formatCents(Math.max(0, r.i.totalCents - r.i.paidCents - r.i.creditedCents))}`, href: `/admin/invoices/${r.i.id}`, status: r.i.status })),
        })),
    );
  }

  if (s.allowed("warranties.view")) {
    tasks.push(
      db
        .select({ w: warranties, c: customers })
        .from(warranties)
        .innerJoin(customers, eq(customers.id, warranties.customerId))
        .where(and(eq(warranties.orgId, s.orgId), locOr(warranties.locationId), or(ilike(warranties.number, like), ilike(warranties.lotNumber, like), custMatch())))
        .orderBy(desc(warranties.createdAt))
        .limit(LIMIT)
        .then((rows) => ({
          key: "warranties",
          label: "Warranties",
          viewAll: `/admin/warranties?q=${encodeURIComponent(q)}`,
          hits: rows.map((r) => ({ id: r.w.id, title: r.w.number, subtitle: [customerName(r.c), r.w.productSeries, `installed ${r.w.installedOn}`].filter(Boolean).join(" · "), href: `/admin/warranties/${r.w.id}`, status: r.w.status })),
        })),
    );
  }

  const groups = await Promise.all(tasks);
  return groups.filter((g): g is SearchGroup => Boolean(g));
}
