import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import * as schema from "../lib/db/schema";
import { DEFAULT_COMPANY } from "../lib/settings";
import { DEFAULT_STAGES } from "../lib/pipeline/stages";
import { DEFAULT_CHECKLIST } from "../lib/jobs/checklist";

async function seedDatabase(db: ReturnType<typeof drizzle<typeof schema>>) {
  const already = await db
    .select()
    .from(schema.customers)
    .where(eq(schema.customers.email, "john.smith@example.com"))
    .limit(1);
  if (already.length) {
    console.log("Database already seeded. Skipping.");
    return;
  }

  const passwordHash = await bcrypt.hash("TintIt!demo", 12);

  await db.insert(schema.settings).values({ key: "company", value: DEFAULT_COMPANY }).onConflictDoNothing();

  const staff = [
    { email: "owner@tintit.local", role: "owner" as const, first: "Ava", last: "Owner" },
    { email: "manager@tintit.local", role: "manager" as const, first: "Marcus", last: "Manager" },
    { email: "sales@tintit.local", role: "sales" as const, first: "Sofia", last: "Sales" },
    { email: "desk@tintit.local", role: "front_desk" as const, first: "Diego", last: "Desk" },
    { email: "installer@tintit.local", role: "installer" as const, first: "Jordan", last: "Installer" },
  ];

  const profiles: Record<string, typeof schema.profiles.$inferSelect> = {};
  for (const s of staff) {
    const [created] = await db
      .insert(schema.profiles)
      .values({
        email: s.email,
        passwordHash,
        firstName: s.first,
        lastName: s.last,
        role: s.role,
      })
      .onConflictDoNothing()
      .returning();
    const row =
      created ??
      (await db.select().from(schema.profiles).where(eq(schema.profiles.email, s.email)))[0];
    profiles[s.role] = row;
  }

  const employees: Record<string, typeof schema.employees.$inferSelect> = {};
  for (const [role, profile] of Object.entries(profiles)) {
    const [created] = await db
      .insert(schema.employees)
      .values({
        profileId: profile.id,
        title: role.replace("_", " "),
        canInstall: role === "installer" || role === "manager",
        canSell: role === "sales" || role === "owner" || role === "manager",
        skills: role === "installer" ? ["automotive", "ceramic", "windshield"] : [],
      })
      .onConflictDoNothing()
      .returning();
    const row =
      created ??
      (await db.select().from(schema.employees).where(eq(schema.employees.profileId, profile.id)))[0];
    employees[role] = row;
  }

  const classDefs = [
    { name: "Coupe", slug: "coupe", windows: 4 },
    { name: "Sedan", slug: "sedan", windows: 5 },
    { name: "Truck", slug: "truck", windows: 5 },
    { name: "SUV", slug: "suv", windows: 6 },
    { name: "Large SUV", slug: "large-suv", windows: 8 },
    { name: "Van", slug: "van", windows: 8 },
    { name: "Specialty", slug: "specialty", windows: 6 },
  ];
  const classes: Record<string, typeof schema.vehicleClasses.$inferSelect> = {};
  for (const [i, c] of classDefs.entries()) {
    const [row] = await db
      .insert(schema.vehicleClasses)
      .values({ name: c.name, slug: c.slug, sortOrder: i, windowCountDefault: c.windows })
      .onConflictDoNothing()
      .returning();
    classes[c.slug] =
      row ?? (await db.select().from(schema.vehicleClasses).where(eq(schema.vehicleClasses.slug, c.slug)))[0];
  }

  const packageDefs = [
    { name: "Standard", slug: "standard", manufacturer: "Generic", series: "Dyed", shade: "20%", years: 5 },
    { name: "Ceramic", slug: "ceramic", manufacturer: "XPEL", series: "Prime XR", shade: "20%", years: 10 },
    {
      name: "Premium Ceramic",
      slug: "premium-ceramic",
      manufacturer: "XPEL",
      series: "Prime XR Plus",
      shade: "15%",
      years: 15,
    },
  ];
  const pkgs: Record<string, typeof schema.packages.$inferSelect> = {};
  for (const [i, p] of packageDefs.entries()) {
    const [row] = await db
      .insert(schema.packages)
      .values({
        name: p.name,
        slug: p.slug,
        filmManufacturer: p.manufacturer,
        filmSeries: p.series,
        shade: p.shade,
        warrantyYears: p.years,
        sortOrder: i,
        description: `${p.name} automotive window film`,
      })
      .onConflictDoNothing()
      .returning();
    pkgs[p.slug] = row ?? (await db.select().from(schema.packages).where(eq(schema.packages.slug, p.slug)))[0];
  }

  const addonDefs = [
    { name: "Windshield", slug: "windshield", price: 19900, duration: 45 },
    { name: "Windshield Strip", slug: "windshield-strip", price: 4900, duration: 20 },
    { name: "Sunroof", slug: "sunroof", price: 7900, duration: 30 },
    { name: "Panoramic Roof", slug: "panoramic-roof", price: 19900, duration: 60 },
    { name: "Tint Removal", slug: "tint-removal", price: 10000, duration: 45 },
  ];
  const ads: Record<string, typeof schema.addons.$inferSelect> = {};
  for (const a of addonDefs) {
    const [row] = await db
      .insert(schema.addons)
      .values({
        name: a.name,
        slug: a.slug,
        defaultPriceCents: a.price,
        durationMinutes: a.duration,
      })
      .onConflictDoNothing()
      .returning();
    ads[a.slug] = row ?? (await db.select().from(schema.addons).where(eq(schema.addons.slug, a.slug)))[0];
  }

  await db
    .insert(schema.services)
    .values({
      name: "Automotive Window Tint",
      slug: "automotive-tint",
      category: "automotive",
      durationMinutes: 150,
      bufferMinutes: 15,
    })
    .onConflictDoNothing();

  const packagePrices: Record<string, Record<string, number>> = {
    coupe: { standard: 24900, ceramic: 34900, "premium-ceramic": 44900 },
    sedan: { standard: 27900, ceramic: 37900, "premium-ceramic": 47900 },
    truck: { standard: 29900, ceramic: 39900, "premium-ceramic": 44900 },
    suv: { standard: 34900, ceramic: 44900, "premium-ceramic": 54900 },
    "large-suv": { standard: 39900, ceramic: 52900, "premium-ceramic": 64900 },
    van: { standard: 39900, ceramic: 52900, "premium-ceramic": 64900 },
    specialty: { standard: 44900, ceramic: 59900, "premium-ceramic": 74900 },
  };

  for (const [classSlug, prices] of Object.entries(packagePrices)) {
    for (const [pkgSlug, price] of Object.entries(prices)) {
      await db.insert(schema.pricingRules).values({
        vehicleClassId: classes[classSlug].id,
        packageId: pkgs[pkgSlug].id,
        coverage: "full_vehicle",
        priceCents: price,
        laborCents: 0,
      });
      await db.insert(schema.pricingRules).values({
        vehicleClassId: classes[classSlug].id,
        packageId: pkgs[pkgSlug].id,
        coverage: "rear_half",
        priceCents: Math.round(price * 0.7),
        laborCents: 0,
      });
    }
    for (const addon of Object.values(ads)) {
      await db.insert(schema.pricingRules).values({
        vehicleClassId: classes[classSlug].id,
        addonId: addon.id,
        priceCents: addon.defaultPriceCents,
      });
    }
  }

  const [location] = await db
    .insert(schema.locations)
    .values({
      name: "TINT it Studio",
      timezone: "America/Chicago",
      city: "",
      state: "",
    })
    .returning();

  const bayNames = ["Bay 1", "Bay 2", "Bay 3"];
  const bayRows = [];
  for (const [i, name] of bayNames.entries()) {
    const [bay] = await db
      .insert(schema.bays)
      .values({ locationId: location.id, name, sortOrder: i })
      .returning();
    bayRows.push(bay);
  }

  for (let day = 0; day <= 6; day++) {
    await db.insert(schema.businessHours).values({
      locationId: location.id,
      dayOfWeek: day,
      openTime: day === 0 ? null : "09:00:00",
      closeTime: day === 0 ? null : "18:00:00",
      closed: day === 0,
    });
  }

  for (const [i, stage] of DEFAULT_STAGES.entries()) {
    await db
      .insert(schema.pipelineStages)
      .values({
        name: stage.name,
        slug: stage.slug,
        sortOrder: i,
        isWon: stage.slug === "completed",
        isLost: stage.slug === "lost",
        autoAdvanceEvent: stage.event,
      })
      .onConflictDoNothing();
  }

  const sources = ["website", "google", "facebook", "instagram", "referral", "walk-in", "phone", "sms", "manual"];
  for (const slug of sources) {
    await db
      .insert(schema.leadSources)
      .values({ name: slug.replace("-", " "), slug })
      .onConflictDoNothing();
  }

  const templates = [
    {
      slug: "lead-confirmation",
      name: "Lead confirmation",
      channel: "sms" as const,
      body: "Thanks for contacting {{companyName}}. We received your tint request and will follow up shortly.",
    },
    {
      slug: "quote-ready",
      name: "Quote ready",
      channel: "sms" as const,
      body: "Your {{vehicle}} tint quote is ready. Total {{quoteTotal}}. Book here: {{quoteUrl}}",
    },
    {
      slug: "abandoned-quote",
      name: "Abandoned quote",
      channel: "sms" as const,
      body: "Still interested in tinting your {{vehicle}}? You can finish your quote here: {{resumeUrl}}",
    },
    {
      slug: "appointment-confirmation",
      name: "Appointment confirmation",
      channel: "sms" as const,
      body: "You're booked at TINT it on {{startsAt}}. Reply CONFIRM or RESCHEDULE.",
    },
    {
      slug: "appointment-reminder-24h",
      name: "24h reminder",
      channel: "sms" as const,
      body: "Reminder: Your tint appointment is tomorrow at {{startsAt}}.",
    },
    {
      slug: "ready-for-pickup",
      name: "Ready for pickup",
      channel: "sms" as const,
      body: "Your {{vehicle}} is finished and ready for pickup. Remaining balance {{balance}}. Pay: {{payUrl}}",
    },
    {
      slug: "missed-call",
      name: "Missed call text-back",
      channel: "sms" as const,
      body: "Sorry we missed your call. This is TINT it. Are you looking for a tint quote or trying to schedule an appointment?",
    },
    {
      slug: "review-request",
      name: "Review request",
      channel: "sms" as const,
      body: "Thanks for choosing TINT it. How did we do? {{reviewUrl}}",
    },
  ];
  for (const t of templates) {
    await db.insert(schema.templates).values(t).onConflictDoNothing();
  }

  await db.insert(schema.automations).values([
    {
      name: "Lead created follow-up",
      slug: "lead-created-followup",
      trigger: "lead.created",
      enabled: true,
      stopOnEvents: ["appointment.booked", "quote.accepted"],
      definition: {
        steps: [
          { type: "send_sms", params: { body: templates[0].body } },
          {
            type: "notify_employee",
            delayMinutes: 15,
            params: { title: "Lead untouched", body: "{{firstName}} has not been contacted." },
          },
          {
            type: "notify_manager",
            delayMinutes: 45,
            params: { title: "Lead still untouched", body: "{{firstName}} still needs follow-up." },
          },
          { type: "send_sms", delayMinutes: 24 * 60 - 60, params: { body: "Checking in on your tint quote. Reply if you have questions." } },
          { type: "send_sms", delayMinutes: 2 * 24 * 60, params: { body: "Still interested in tinting your {{vehicle}}? We can hold a bay this week." } },
          { type: "send_sms", delayMinutes: 4 * 24 * 60, params: { body: "Final follow-up from TINT it — reply BOOK to schedule." } },
        ],
      },
    },
    {
      name: "Abandoned quote recovery",
      slug: "abandoned-quote",
      trigger: "quote.abandoned",
      enabled: true,
      stopOnEvents: ["quote.generated", "quote.accepted", "appointment.booked"],
      definition: {
        steps: [{ type: "send_sms", delayMinutes: 30, params: { body: templates[2].body } }],
      },
    },
    {
      name: "Appointment booked",
      slug: "appointment-booked",
      trigger: "appointment.booked",
      enabled: true,
      stopOnEvents: ["appointment.cancelled"],
      definition: {
        steps: [{ type: "send_sms", params: { body: templates[3].body } }],
      },
    },
    {
      name: "Job ready for pickup",
      slug: "job-ready",
      trigger: "job.ready",
      enabled: true,
      definition: {
        steps: [{ type: "send_sms", params: { body: templates[5].body } }],
      },
    },
    {
      name: "Review request",
      slug: "review-request",
      trigger: "job.completed",
      enabled: true,
      definition: {
        steps: [{ type: "send_sms", delayMinutes: 48 * 60, params: { body: templates[7].body } }],
      },
    },
  ]).onConflictDoNothing();

  await db.insert(schema.campaigns).values([
    { name: "6 month follow-up", slug: "6-month", trigger: "job.completed", delayDays: 180, enabled: true },
    { name: "12 month check-in", slug: "12-month", trigger: "job.completed", delayDays: 365, enabled: true },
    { name: "18 month reactivation", slug: "18-month", trigger: "job.completed", delayDays: 540, enabled: true },
  ]).onConflictDoNothing();

  await db.insert(schema.inventoryItems).values([
    {
      manufacturer: "XPEL",
      series: "Prime XR Plus",
      shade: "15%",
      widthInches: 60,
      originalLengthFeet: 100,
      remainingFeet: 42,
      costCentsPerRoll: 45000,
      supplier: "XPEL",
      reorderPointFeet: 25,
      sku: "XRPLUS-15-60",
    },
    {
      manufacturer: "XPEL",
      series: "Prime XR",
      shade: "20%",
      widthInches: 60,
      originalLengthFeet: 100,
      remainingFeet: 18,
      costCentsPerRoll: 32000,
      supplier: "XPEL",
      reorderPointFeet: 20,
      sku: "XR-20-60",
    },
  ]);

  const faqs = [
    ["How long does a tint job take?", "Most automotive jobs take 2–4 hours depending on coverage and removal."],
    ["When can I roll my windows down?", "Wait 3–5 days so the film can cure."],
    ["Do you tint windshields?", "Yes, where legal. Ask us about windshield ceramic options."],
    ["Is ceramic tint worth it?", "Ceramic rejects more heat and IR than dyed film while staying color-stable."],
  ];
  for (const [i, [q, a]] of faqs.entries()) {
    await db.insert(schema.faqs).values({ question: q, answer: a, sortOrder: i });
  }

  await db.insert(schema.reviewDisplay).values([
    { author: "Chris P.", rating: 5, body: "F-150 looks factory. No bubbling, easy drop-off.", source: "google", sortOrder: 0 },
    { author: "Maya R.", rating: 5, body: "Ceramic on the Model Y killed the heat. Booking was painless.", source: "google", sortOrder: 1 },
    { author: "Luis G.", rating: 5, body: "Honest quote, on time, warranty in my email before I left.", source: "google", sortOrder: 2 },
  ]);

  await db.insert(schema.serviceAreas).values([
    { name: "Metro", slug: "metro", published: true },
  ]);

  const pages = [
    { slug: "home", title: "Precision window tint", seoTitle: "TINT it | Automotive Window Tint", seoDescription: "Ceramic and premium window tint. Instant quotes. Online booking." },
    { slug: "automotive", title: "Automotive Window Tint", seoTitle: "Automotive Tint | TINT it", seoDescription: "Full vehicle, windshield, and ceramic automotive tint." },
    { slug: "residential", title: "Residential Window Tint", seoTitle: "Residential Tint | TINT it", seoDescription: "Home window film for heat, glare, and privacy." },
    { slug: "commercial", title: "Commercial Window Tint", seoTitle: "Commercial Tint | TINT it", seoDescription: "Storefront and office window tint." },
    { slug: "ceramic", title: "Ceramic Tint", seoTitle: "Ceramic Tint | TINT it", seoDescription: "High-heat rejection ceramic film." },
    { slug: "packages", title: "Tint Packages", seoTitle: "Tint Packages | TINT it", seoDescription: "Standard, ceramic, and premium ceramic packages." },
    { slug: "windshield", title: "Windshield Tint", seoTitle: "Windshield Tint | TINT it", seoDescription: "Legal windshield ceramic and visor strips." },
    { slug: "about", title: "About TINT it", seoTitle: "About | TINT it", seoDescription: "Craft-first window tint shop." },
    { slug: "financing", title: "Financing", seoTitle: "Financing | TINT it", seoDescription: "Ask about financing options for larger jobs." },
  ];
  for (const p of pages) {
    await db.insert(schema.cmsPages).values({ ...p, body: { headline: p.title } }).onConflictDoNothing();
  }

  const [john] = await db
    .insert(schema.customers)
    .values({
      firstName: "John",
      lastName: "Smith",
      phone: "+15551230001",
      email: "john.smith@example.com",
      source: "google",
      assignedEmployeeId: employees.sales.id,
    })
    .returning();
  const [sarah] = await db
    .insert(schema.customers)
    .values({
      firstName: "Sarah",
      lastName: "Martinez",
      phone: "+15551230002",
      email: "sarah.martinez@example.com",
      source: "instagram",
      assignedEmployeeId: employees.sales.id,
    })
    .returning();

  const [f150] = await db
    .insert(schema.vehicles)
    .values({
      customerId: john.id,
      year: 2025,
      make: "Ford",
      model: "F-150",
      color: "Oxford White",
      vehicleClassId: classes.truck.id,
    })
    .returning();
  const [modelY] = await db
    .insert(schema.vehicles)
    .values({
      customerId: sarah.id,
      year: 2024,
      make: "Tesla",
      model: "Model Y",
      color: "Midnight Silver",
      vehicleClassId: classes.suv.id,
    })
    .returning();

  const stages = await db.select().from(schema.pipelineStages);
  const stage = (slug: string) => stages.find((s) => s.slug === slug)!;
  const google = (await db.select().from(schema.leadSources).where(eq(schema.leadSources.slug, "google")))[0];
  const ig = (await db.select().from(schema.leadSources).where(eq(schema.leadSources.slug, "instagram")))[0];

  const [johnQuote] = await db
    .insert(schema.quotes)
    .values({
      number: "Q-1001",
      customerId: john.id,
      vehicleId: f150.id,
      packageId: pkgs["premium-ceramic"].id,
      vehicleClassId: classes.truck.id,
      coverage: "full_vehicle",
      status: "accepted",
      year: 2025,
      make: "Ford",
      model: "F-150",
      vehicleType: "truck",
      windshield: true,
      tintRemoval: false,
      subtotalCents: 64800,
      taxCents: 0,
      totalCents: 64900,
      depositCents: 16225,
      acceptedAt: new Date(),
    })
    .returning();

  const [sarahQuote] = await db
    .insert(schema.quotes)
    .values({
      number: "Q-1002",
      customerId: sarah.id,
      vehicleId: modelY.id,
      packageId: pkgs.ceramic.id,
      vehicleClassId: classes.suv.id,
      coverage: "full_vehicle",
      status: "sent",
      year: 2024,
      make: "Tesla",
      model: "Model Y",
      vehicleType: "suv",
      windshield: true,
      subtotalCents: 89900,
      totalCents: 89900,
      depositCents: 22475,
      sentAt: new Date(),
    })
    .returning();

  const [johnLead] = await db
    .insert(schema.leads)
    .values({
      customerId: john.id,
      vehicleId: f150.id,
      firstName: "John",
      lastName: "Smith",
      phone: john.phone,
      email: john.email,
      requestedService: "automotive tint",
      packageId: pkgs["premium-ceramic"].id,
      quoteId: johnQuote.id,
      quoteAmountCents: 64900,
      sourceId: google.id,
      source: "google",
      assignedEmployeeId: employees.sales.id,
      pipelineStageId: stage("completed").id,
      status: "completed",
    })
    .returning();

  await db
    .insert(schema.leads)
    .values({
      customerId: sarah.id,
      vehicleId: modelY.id,
      firstName: "Sarah",
      lastName: "Martinez",
      phone: sarah.phone,
      email: sarah.email,
      requestedService: "automotive tint",
      packageId: pkgs.ceramic.id,
      quoteId: sarahQuote.id,
      quoteAmountCents: 89900,
      sourceId: ig.id,
      source: "instagram",
      assignedEmployeeId: employees.sales.id,
      pipelineStageId: stage("quote_sent").id,
      status: "quote_sent",
    });

  await db.update(schema.quotes).set({ leadId: johnLead.id }).where(eq(schema.quotes.id, johnQuote.id));

  const start = new Date();
  start.setHours(10, 0, 0, 0);
  const end = new Date(start);
  end.setHours(13, 0, 0, 0);

  const [appt] = await db
    .insert(schema.appointments)
    .values({
      number: "A-1001",
      customerId: john.id,
      vehicleId: f150.id,
      quoteId: johnQuote.id,
      leadId: johnLead.id,
      bayId: bayRows[0].id,
      installerEmployeeId: employees.installer.id,
      locationId: location.id,
      status: "completed",
      startsAt: start,
      endsAt: end,
      durationMinutes: 150,
    })
    .returning();

  const [job] = await db
    .insert(schema.jobs)
    .values({
      number: "J-1001",
      customerId: john.id,
      vehicleId: f150.id,
      appointmentId: appt.id,
      quoteId: johnQuote.id,
      leadId: johnLead.id,
      packageId: pkgs["premium-ceramic"].id,
      bayId: bayRows[0].id,
      installerEmployeeId: employees.installer.id,
      status: "completed",
      filmManufacturer: "XPEL",
      filmSeries: "Prime XR Plus",
      shade: "15%",
      coverage: "full_vehicle",
      scheduledStart: start,
      expectedCompletion: end,
      startedAt: start,
      completedAt: end,
      readyAt: end,
      priceCents: 64900,
      depositCents: 16225,
      balanceCents: 0,
      checkInMileage: 1280,
      checkInFuel: "3/4",
    })
    .returning();

  await db.insert(schema.jobChecklistItems).values(
    DEFAULT_CHECKLIST.map((item, i) => ({
      jobId: job.id,
      key: item.key,
      label: item.label,
      sortOrder: i,
      completedAt: end,
      completedById: profiles.installer.id,
    })),
  );

  await db.insert(schema.payments).values([
    {
      customerId: john.id,
      jobId: job.id,
      appointmentId: appt.id,
      quoteId: johnQuote.id,
      amountCents: 16225,
      method: "stripe",
      status: "manual",
      kind: "deposit",
    },
    {
      customerId: john.id,
      jobId: job.id,
      amountCents: 48675,
      method: "cash",
      status: "manual",
      kind: "balance",
    },
  ]);

  const [invoice] = await db
    .insert(schema.invoices)
    .values({
      number: "INV-1001",
      customerId: john.id,
      vehicleId: f150.id,
      jobId: job.id,
      quoteId: johnQuote.id,
      status: "paid",
      subtotalCents: 64900,
      totalCents: 64900,
      amountPaidCents: 64900,
      balanceCents: 0,
      paidAt: end,
    })
    .returning();

  await db.insert(schema.invoiceItems).values({
    invoiceId: invoice.id,
    label: "Premium Ceramic — Full Vehicle",
    quantity: 1,
    unitPriceCents: 64900,
    totalCents: 64900,
  });

  await db.insert(schema.warranties).values({
    number: "W-1001",
    customerId: john.id,
    vehicleId: f150.id,
    jobId: job.id,
    filmManufacturer: "XPEL",
    filmSeries: "Prime XR Plus",
    shade: "15%",
    coverage: "full_vehicle",
    installerEmployeeId: employees.installer.id,
    installDate: new Date().toISOString().slice(0, 10),
  });

  const [convo] = await db
    .insert(schema.conversations)
    .values({ customerId: john.id, channel: "sms" })
    .returning();
  await db.insert(schema.messages).values([
    {
      conversationId: convo.id,
      customerId: john.id,
      channel: "sms",
      direction: "outbound",
      status: "not_configured",
      toAddress: john.phone,
      body: "Thanks for contacting TINT it. We received your tint request.",
      failureReason: "Twilio credentials are not configured",
    },
    {
      conversationId: convo.id,
      customerId: john.id,
      channel: "sms",
      direction: "inbound",
      status: "delivered",
      fromAddress: john.phone,
      body: "Sounds good — see you at 10.",
    },
  ]);

  await db.insert(schema.counters).values([
    { key: "quotes", value: 1002 },
    { key: "appointments", value: 1001 },
    { key: "jobs", value: 1001 },
    { key: "invoices", value: 1001 },
    { key: "warranties", value: 1001 },
  ]).onConflictDoNothing();

  console.log("Seed complete.");
  console.log("Staff login: owner@tintit.local / TintIt!demo");
}

export { seedDatabase };

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required to seed");
  const client = postgres(url, { max: 1 });
  const db = drizzle(client, { schema });
  await seedDatabase(db);
  await client.end();
}

const isDirect = process.argv[1]?.includes("seed");
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
