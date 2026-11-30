import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getCtx } from "@/lib/auth/session";
import { customers } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { getPublicOrg } from "@/lib/services/core";
import { quoteCatalog } from "@/lib/services/quote-flow";
import { POPULAR_MAKES } from "@/lib/integrations/vehicle-data";
import { isCoverageKey } from "@/lib/catalog/coverage";
import { QuoteWizard, type PrefillContact, type QuoteInitial } from "@/components/quote/quote-wizard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Instant Tint Quote",
  description: "Get a live window tint price for your vehicle in about two minutes, or request a free residential or commercial consultation.",
};

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function QuotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const db = await getDb();
  const org = await getPublicOrg(db);
  const catalog = await quoteCatalog(db, org.id);

  const classKey = one(sp.class);
  const vehicleClassId = catalog.vehicleClasses.find((c) => c.key === classKey || c.id === classKey)?.id ?? null;
  const coverage = (one(sp.coverage) ?? "").split(",").map((k) => k.trim()).filter(isCoverageKey);
  const vltNum = Number(one(sp.vlt));
  const vlt = Number.isInteger(vltNum) && catalog.films.some((f) => f.vltOptions.includes(vltNum)) ? vltNum : null;
  const filmId = catalog.films.find((f) => f.id === one(sp.film))?.id ?? null;
  const svc = one(sp.service);
  const service: QuoteInitial["service"] =
    svc === "residential" || svc === "commercial" || svc === "automotive" ? svc : vehicleClassId || coverage.length || vlt !== null || filmId ? "automotive" : null;
  const ref = one(sp.ref)?.replace(/[^A-Za-z0-9]/g, "").slice(0, 20) || null;

  let prefill: PrefillContact = null;
  const ctx = await getCtx();
  if (ctx?.kind === "customer" && ctx.customerId) {
    const [c] = await db.select().from(customers).where(and(eq(customers.id, ctx.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (c) prefill = { firstName: c.firstName ?? "", lastName: c.lastName ?? "", email: c.email ?? "", phone: c.phone ?? "" };
  }

  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear + 1 - 1990 + 1 }, (_, i) => thisYear + 1 - i);

  return <QuoteWizard catalog={catalog} years={years} makes={POPULAR_MAKES} initial={{ service, vehicleClassId, coverage, vlt, filmId, ref }} prefill={prefill} />;
}
