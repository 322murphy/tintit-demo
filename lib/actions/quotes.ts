"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { leads, leadSources, pipelineStages, quoteItems, quotes, vehicles } from "@/lib/db/schema";
import { findOrCreateCustomer } from "@/lib/customers/upsert";
import { computeQuote, type Coverage } from "@/lib/pricing/engine";
import { loadPricingCatalog } from "@/lib/pricing/catalog";
import { calcDeposit, getCompanySettings } from "@/lib/settings";
import { nextNumber } from "@/lib/numbers";
import { emitDomainEvent } from "@/lib/events/emit";
import { randomBytes } from "crypto";
import { headers } from "next/headers";
import { rateLimit } from "@/lib/rate-limit";

function asBool(v: FormDataEntryValue | null) {
  return v === "on" || v === "true" || v === "1";
}

export async function startOrUpdateQuote(input: {
  quoteId?: string;
  year?: number;
  make?: string;
  model?: string;
  vehicleType?: string;
  currentTint?: string;
  coverage?: Coverage;
  packageSlug?: string;
  windshield?: boolean;
  windshieldStrip?: boolean;
  sunroof?: boolean;
  panoramicRoof?: boolean;
  tintRemoval?: boolean;
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  utm?: Record<string, string | undefined>;
  landingPage?: string;
}) {
  const db = await getDb();
  const company = await getCompanySettings();
  const catalog = await loadPricingCatalog();
  const resumeToken = randomBytes(16).toString("hex");

  let quote;
  if (input.quoteId) {
    const [existing] = await db.select().from(quotes).where(eq(quotes.id, input.quoteId)).limit(1);
    quote = existing;
  }

  const vehicleType = input.vehicleType ?? quote?.vehicleType ?? "sedan";
  const packageSlug = input.packageSlug ?? "ceramic";
  const coverage = input.coverage ?? quote?.coverage ?? "full_vehicle";

  let totals = {
    lines: [] as ReturnType<typeof computeQuote>["lines"],
    subtotalCents: 0,
    discountCents: 0,
    taxCents: 0,
    totalCents: 0,
  };
  let computed = false;
  if (input.packageSlug && input.vehicleType) {
    try {
      totals = computeQuote(
        {
          vehicleClassSlug: vehicleType,
          packageSlug,
          coverage,
          windshield: input.windshield,
          windshieldStrip: input.windshieldStrip,
          sunroof: input.sunroof,
          panoramicRoof: input.panoramicRoof,
          tintRemoval: input.tintRemoval,
          taxRateBps: company.taxRateBps,
        },
        catalog,
      );
      computed = true;
    } catch {
      computed = false;
    }
  }

  const depositCents = computed ? calcDeposit(totals.totalCents, company) : 0;
  const pkg = catalog.packages.find((p) => p.slug === packageSlug);
  const cls = catalog.classes.find((c) => c.slug === vehicleType);

  const values = {
    year: input.year ?? quote?.year,
    make: input.make ?? quote?.make,
    model: input.model ?? quote?.model,
    vehicleType,
    currentTint: input.currentTint ?? quote?.currentTint,
    coverage,
    packageId: pkg?.id ?? quote?.packageId,
    vehicleClassId: cls?.id ?? quote?.vehicleClassId,
    windshield: input.windshield ?? quote?.windshield ?? false,
    windshieldStrip: input.windshieldStrip ?? quote?.windshieldStrip ?? false,
    sunroof: input.sunroof ?? quote?.sunroof ?? false,
    panoramicRoof: input.panoramicRoof ?? quote?.panoramicRoof ?? false,
    tintRemoval: input.tintRemoval ?? quote?.tintRemoval ?? false,
    subtotalCents: totals.subtotalCents,
    taxCents: totals.taxCents,
    totalCents: totals.totalCents,
    depositCents,
    updatedAt: new Date(),
    status: computed ? ("started" as const) : ("draft" as const),
  };

  if (quote) {
    await db.update(quotes).set(values).where(eq(quotes.id, quote.id));
  } else {
    const number = await nextNumber("quotes", "Q");
    const [created] = await db
      .insert(quotes)
      .values({
        number,
        resumeToken,
        ...values,
      })
      .returning();
    quote = created;
    await emitDomainEvent("quote.started", { quoteId: quote.id });
  }

  const hasContact = Boolean(input.phone || input.email);
  if (hasContact && quote) {
    const customer = await findOrCreateCustomer({
      firstName: input.firstName || "Unknown",
      lastName: input.lastName,
      phone: input.phone,
      email: input.email,
      source: input.utm?.utm_source ?? "quote",
    });

    let vehicleId = quote.vehicleId;
    if (input.year && input.make && input.model) {
      const [vehicle] = await db
        .insert(vehicles)
        .values({
          customerId: customer.id,
          year: input.year,
          make: input.make,
          model: input.model,
          vehicleClassId: cls?.id,
        })
        .returning();
      vehicleId = vehicle.id;
    }

    const [source] = await db
      .select()
      .from(leadSources)
      .where(eq(leadSources.slug, input.utm?.utm_source || "website"))
      .limit(1);
    const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.slug, "new_lead")).limit(1);

    let leadId = quote.leadId;
    if (!leadId) {
      const [lead] = await db
        .insert(leads)
        .values({
          customerId: customer.id,
          vehicleId,
          firstName: customer.firstName,
          lastName: customer.lastName,
          phone: customer.phone,
          email: customer.email,
          requestedService: "automotive tint",
          packageId: pkg?.id,
          quoteId: quote.id,
          quoteAmountCents: totals.totalCents,
          sourceId: source?.id,
          source: input.utm?.utm_source ?? "website",
          campaign: input.utm?.utm_campaign,
          landingPage: input.landingPage,
          utmSource: input.utm?.utm_source,
          utmMedium: input.utm?.utm_medium,
          utmCampaign: input.utm?.utm_campaign,
          utmTerm: input.utm?.utm_term,
          utmContent: input.utm?.utm_content,
          pipelineStageId: stage?.id,
          status: "new",
        })
        .returning();
      leadId = lead.id;
      await emitDomainEvent("lead.created", {
        leadId,
        customerId: customer.id,
        quoteId: quote.id,
        phone: customer.phone,
        email: customer.email,
        firstName: customer.firstName,
        vehicle: [input.year, input.make, input.model].filter(Boolean).join(" "),
        companyName: company.name,
        quoteTotal: (totals.totalCents / 100).toFixed(2),
      });
    }

    await db
      .update(quotes)
      .set({ customerId: customer.id, vehicleId, leadId, updatedAt: new Date() })
      .where(eq(quotes.id, quote.id));

    quote = { ...quote, customerId: customer.id, vehicleId, leadId };
  }

  if (computed && quote) {
    await db.delete(quoteItems).where(eq(quoteItems.quoteId, quote.id));
    if (totals.lines.length) {
      await db.insert(quoteItems).values(
        totals.lines.map((line, i) => ({
          quoteId: quote!.id,
          kind: line.kind,
          label: line.label,
          quantity: 1,
          unitPriceCents: line.totalCents,
          totalCents: line.totalCents,
          packageId: line.packageId,
          addonId: line.addonId,
          sortOrder: i,
        })),
      );
    }
  }

  return { quoteId: quote!.id, resumeToken: quote!.resumeToken, totals, computed };
}

export async function generateQuote(quoteId: string) {
  const db = await getDb();
  const [quote] = await db.select().from(quotes).where(eq(quotes.id, quoteId)).limit(1);
  if (!quote) throw new Error("Quote not found");
  await db
    .update(quotes)
    .set({ status: "sent", sentAt: new Date(), updatedAt: new Date() })
    .where(eq(quotes.id, quoteId));
  await emitDomainEvent("quote.generated", {
    quoteId,
    leadId: quote.leadId,
    customerId: quote.customerId,
    totalCents: quote.totalCents,
  });
  await emitDomainEvent("quote.sent", {
    quoteId,
    leadId: quote.leadId,
    customerId: quote.customerId,
  });
  return quote;
}

export async function markQuoteViewed(quoteId: string) {
  const db = await getDb();
  const [quote] = await db.select().from(quotes).where(eq(quotes.id, quoteId)).limit(1);
  if (!quote) return;
  if (!quote.viewedAt) {
    await db.update(quotes).set({ status: "viewed", viewedAt: new Date(), updatedAt: new Date() }).where(eq(quotes.id, quoteId));
    await emitDomainEvent("quote.viewed", { quoteId, leadId: quote.leadId, customerId: quote.customerId });
  }
}

export async function acceptQuote(quoteId: string) {
  const db = await getDb();
  const [quote] = await db.select().from(quotes).where(eq(quotes.id, quoteId)).limit(1);
  if (!quote) throw new Error("Quote not found");
  await db
    .update(quotes)
    .set({ status: "accepted", acceptedAt: new Date(), updatedAt: new Date() })
    .where(eq(quotes.id, quoteId));
  await emitDomainEvent("quote.accepted", { quoteId, leadId: quote.leadId, customerId: quote.customerId });
  return quote;
}

export async function abandonQuoteIfNeeded(quoteId: string) {
  const db = await getDb();
  const [quote] = await db.select().from(quotes).where(eq(quotes.id, quoteId)).limit(1);
  if (!quote) return;
  if (["accepted", "sent", "viewed", "declined"].includes(quote.status)) return;
  if (!quote.customerId) return;
  await db.update(quotes).set({ status: "abandoned", updatedAt: new Date() }).where(eq(quotes.id, quoteId));
  await emitDomainEvent("quote.abandoned", {
    quoteId,
    leadId: quote.leadId,
    customerId: quote.customerId,
    resumeUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/quote?resume=${quote.resumeToken}`,
    vehicle: [quote.year, quote.make, quote.model].filter(Boolean).join(" "),
  });
}

export async function publicQuoteStep(formData: FormData) {
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  if (!rateLimit(`quote:${ip}`, 40, 60_000).ok) {
    throw new Error("Too many quote attempts. Try again shortly.");
  }
  const result = await startOrUpdateQuote({
    quoteId: String(formData.get("quoteId") || "") || undefined,
    year: formData.get("year") ? Number(formData.get("year")) : undefined,
    make: String(formData.get("make") || "") || undefined,
    model: String(formData.get("model") || "") || undefined,
    vehicleType: String(formData.get("vehicleType") || "") || undefined,
    currentTint: String(formData.get("currentTint") || "") || undefined,
    coverage: (String(formData.get("coverage") || "full_vehicle") as Coverage) || undefined,
    packageSlug: String(formData.get("packageSlug") || "") || undefined,
    windshield: asBool(formData.get("windshield")),
    windshieldStrip: asBool(formData.get("windshieldStrip")),
    sunroof: asBool(formData.get("sunroof")),
    panoramicRoof: asBool(formData.get("panoramicRoof")),
    tintRemoval: asBool(formData.get("tintRemoval")),
    firstName: String(formData.get("firstName") || "") || undefined,
    lastName: String(formData.get("lastName") || "") || undefined,
    phone: String(formData.get("phone") || "") || undefined,
    email: String(formData.get("email") || "") || undefined,
    landingPage: "/quote",
    utm: {
      utm_source: String(formData.get("utm_source") || "") || undefined,
      utm_medium: String(formData.get("utm_medium") || "") || undefined,
      utm_campaign: String(formData.get("utm_campaign") || "") || undefined,
    },
  });
  if (result.computed) {
    await generateQuote(result.quoteId);
  }
  return result;
}
