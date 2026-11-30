import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  doublePrecision,
  date,
  index,
  uniqueIndex,
  unique,
  primaryKey,
  check,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/* ────────────────────────────────────────────────────────────────────────────
 * Conventions
 *  - Every tenant table carries org_id; location-bound tables carry location_id.
 *  - Money is integer cents. Percentages are basis points (1% = 100 bps).
 *  - Timestamps are timestamptz (UTC); display converts to the location time zone.
 *  - is_sample marks development seed rows so they can be purged before go-live.
 * ──────────────────────────────────────────────────────────────────────────── */

const id = () => uuid("id").primaryKey().defaultRandom();
const tz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => tz("created_at").notNull().defaultNow();
const updatedAt = () => tz("updated_at").notNull().defaultNow();
const cents = (name: string) => integer(name).notNull().default(0);
const sample = () => boolean("is_sample").notNull().default(false);

export type WeeklyHours = Record<string, { open: string; close: string } | null>;
export type Address = { line1?: string; line2?: string; city?: string; state?: string; postalCode?: string; country?: string };

/* ─────────────────────────────── Organization ─────────────────────────────── */

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  slug: text("slug").notNull().unique(),
  isDemo: boolean("is_demo").notNull().default(false),
  onboardingCompletedAt: tz("onboarding_completed_at"),
  createdAt: createdAt(),
});

export const locations = pgTable(
  "locations",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    country: text("country").notNull().default("US"),
    phone: text("phone"),
    email: text("email"),
    timezone: text("timezone").notNull().default("America/Chicago"),
    hours: jsonb("hours").$type<WeeklyHours>().notNull().default({}),
    taxRateBps: integer("tax_rate_bps").notNull().default(0),
    taxLabor: boolean("tax_labor").notNull().default(true),
    bookingRules: jsonb("booking_rules")
      .$type<{ slotIntervalMin: number; bufferMin: number; leadTimeHours: number; maxDaysAhead: number; holdMinutes: number; onlineBooking: boolean }>()
      .notNull()
      .default({ slotIntervalMin: 30, bufferMin: 15, leadTimeHours: 12, maxDaysAhead: 60, holdMinutes: 15, onlineBooking: true }),
    serviceKeys: jsonb("service_keys").$type<string[]>().notNull().default([]),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    isSample: sample(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("locations_org_slug").on(t.orgId, t.slug)],
);

export const closures = pgTable("closures", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  date: date("date").notNull(),
  reason: text("reason").notNull(),
  createdAt: createdAt(),
});

export const roles = pgTable(
  "roles",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    isSystem: boolean("is_system").notNull().default(false),
    allLocations: boolean("all_locations").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("roles_org_key").on(t.orgId, t.key)],
);

export const users = pgTable(
  "users",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    kind: text("kind").$type<"staff" | "customer" | "partner">().notNull().default("staff"),
    email: text("email").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    passwordHash: text("password_hash"),
    roleKey: text("role_key").notNull(),
    customerId: uuid("customer_id").references((): AnyPgColumn => customers.id),
    fleetAccountId: uuid("fleet_account_id").references((): AnyPgColumn => fleetAccounts.id),
    isActive: boolean("is_active").notNull().default(true),
    mfaEnabled: boolean("mfa_enabled").notNull().default(false),
    sessionVersion: integer("session_version").notNull().default(1),
    lastLoginAt: tz("last_login_at"),
    isSample: sample(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_org_email_kind").on(t.orgId, t.email, t.kind)],
);

export const locationMemberships = pgTable(
  "location_memberships",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").notNull().references(() => locations.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.locationId] })],
);

export const employeeProfiles = pgTable("employee_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  title: text("title"),
  department: text("department"),
  employmentType: text("employment_type").notNull().default("full_time"),
  hireDate: date("hire_date"),
  hourlyCostCents: cents("hourly_cost_cents"),
  skills: jsonb("skills").$type<string[]>().notNull().default([]),
  certifications: jsonb("certifications").$type<{ name: string; issuer?: string; expiresOn?: string }[]>().notNull().default([]),
  workingHours: jsonb("working_hours").$type<WeeklyHours>().notNull().default({}),
  commission: jsonb("commission").$type<{ salesBps: number; installBps: number; flatPerJobCents: number }>().notNull().default({ salesBps: 0, installBps: 0, flatPerJobCents: 0 }),
  color: text("color").notNull().default("#F5C400"),
  isInstaller: boolean("is_installer").notNull().default(false),
  notes: text("notes"),
});

export const timeOffRequests = pgTable("time_off_requests", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  startsAt: tz("starts_at").notNull(),
  endsAt: tz("ends_at").notNull(),
  reason: text("reason"),
  status: text("status").$type<"pending" | "approved" | "denied">().notNull().default("pending"),
  decidedBy: uuid("decided_by").references(() => users.id),
  createdAt: createdAt(),
});

export const businessSettings = pgTable(
  "business_settings",
  {
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: updatedAt(),
    updatedBy: uuid("updated_by").references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.key] })],
);

export const numberSequences = pgTable(
  "number_sequences",
  {
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    prefix: text("prefix").notNull(),
    nextValue: integer("next_value").notNull().default(1001),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.key] })],
);

export const featureFlags = pgTable(
  "feature_flags",
  {
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    description: text("description"),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.key] })],
);

/* ─────────────────────────────────── CRM ─────────────────────────────────── */

export const fleetAccounts = pgTable("fleet_accounts", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  name: text("name").notNull(),
  type: text("type").$type<"dealership" | "fleet">().notNull(),
  billingEmail: text("billing_email"),
  phone: text("phone"),
  billingAddress: jsonb("billing_address").$type<Address>().notNull().default({}),
  paymentTermsDays: integer("payment_terms_days").notNull().default(30),
  creditLimitCents: cents("credit_limit_cents"),
  discountBps: integer("discount_bps").notNull().default(0),
  poRequired: boolean("po_required").notNull().default(false),
  status: text("status").$type<"active" | "on_hold" | "closed">().notNull().default("active"),
  notes: text("notes"),
  isSample: sample(),
  createdAt: createdAt(),
});

export const customers = pgTable(
  "customers",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    type: text("type")
      .$type<"individual" | "residential" | "commercial" | "dealership" | "fleet" | "property_manager" | "contractor" | "referral_partner">()
      .notNull()
      .default("individual"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    companyName: text("company_name"),
    email: text("email"),
    phone: text("phone"),
    phoneNormalized: text("phone_normalized"),
    preferredContact: text("preferred_contact").$type<"email" | "sms" | "phone">().notNull().default("sms"),
    leadSource: text("lead_source"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    fleetAccountId: uuid("fleet_account_id").references(() => fleetAccounts.id),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    billingAddress: jsonb("billing_address").$type<Address>().notNull().default({}),
    notes: text("notes"),
    customFields: jsonb("custom_fields").$type<Record<string, string>>().notNull().default({}),
    referralCode: text("referral_code"),
    referredByCustomerId: uuid("referred_by_customer_id").references((): AnyPgColumn => customers.id),
    marketingEmailOptIn: boolean("marketing_email_opt_in").notNull().default(false),
    marketingSmsOptIn: boolean("marketing_sms_opt_in").notNull().default(false),
    smsOptedOut: boolean("sms_opted_out").notNull().default(false),
    emailOptedOut: boolean("email_opted_out").notNull().default(false),
    mergedIntoId: uuid("merged_into_id").references((): AnyPgColumn => customers.id),
    isSample: sample(),
    deletedAt: tz("deleted_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("customers_org_email").on(t.orgId, t.email),
    index("customers_org_phone").on(t.orgId, t.phoneNormalized),
    index("customers_org_name").on(t.orgId, t.lastName, t.firstName),
    uniqueIndex("customers_referral_code").on(t.referralCode),
  ],
);

export const vehicleClasses = pgTable(
  "vehicle_classes",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    complexitySurchargeCents: cents("complexity_surcharge_cents"),
    durationMultiplierPct: integer("duration_multiplier_pct").notNull().default(100),
    requiresManualReview: boolean("requires_manual_review").notNull().default(false),
    position: integer("position").notNull().default(0),
  },
  (t) => [uniqueIndex("vehicle_classes_org_key").on(t.orgId, t.key)],
);

export const vehicleClassOverrides = pgTable("vehicle_class_overrides", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  make: text("make").notNull(),
  model: text("model").notNull(),
  vehicleClassId: uuid("vehicle_class_id").notNull().references(() => vehicleClasses.id),
  note: text("note"),
});

export const vehicles = pgTable(
  "vehicles",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    customerId: uuid("customer_id").references(() => customers.id),
    fleetAccountId: uuid("fleet_account_id").references(() => fleetAccounts.id),
    year: integer("year"),
    make: text("make").notNull(),
    model: text("model").notNull(),
    trim: text("trim"),
    bodyStyle: text("body_style"),
    vehicleClassId: uuid("vehicle_class_id").references(() => vehicleClasses.id),
    doors: integer("doors"),
    vin: text("vin"),
    plate: text("plate"),
    color: text("color"),
    existingTint: text("existing_tint"),
    unitNumber: text("unit_number"),
    notes: text("notes"),
    isSample: sample(),
    createdAt: createdAt(),
  },
  (t) => [index("vehicles_customer").on(t.customerId), index("vehicles_vin").on(t.orgId, t.vin)],
);

export const properties = pgTable("properties", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  name: text("name").notNull(),
  kind: text("kind").$type<"residential" | "commercial">().notNull(),
  addressLine1: text("address_line1"),
  city: text("city"),
  state: text("state"),
  postalCode: text("postal_code"),
  buildings: integer("buildings").notNull().default(1),
  floors: integer("floors").notNull().default(1),
  accessNotes: text("access_notes"),
  notes: text("notes"),
  isSample: sample(),
  createdAt: createdAt(),
});

export const propertyWindows = pgTable("property_windows", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  propertyId: uuid("property_id").notNull().references(() => properties.id, { onDelete: "cascade" }),
  building: text("building"),
  floor: text("floor"),
  room: text("room").notNull(),
  label: text("label"),
  widthIn: doublePrecision("width_in").notNull(),
  heightIn: doublePrecision("height_in").notNull(),
  quantity: integer("quantity").notNull().default(1),
  glassType: text("glass_type").notNull().default("single_clear"),
  orientation: text("orientation"),
  existingFilm: boolean("existing_film").notNull().default(false),
  condition: text("condition"),
  accessRequirement: text("access_requirement").$type<"none" | "ladder" | "lift" | "scaffold">().notNull().default("none"),
  notes: text("notes"),
  createdAt: createdAt(),
});

export const pipelineStages = pgTable(
  "pipeline_stages",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    probability: integer("probability").notNull().default(0),
    kind: text("kind").$type<"open" | "won" | "lost">().notNull().default("open"),
  },
  (t) => [uniqueIndex("pipeline_stages_org_key").on(t.orgId, t.key)],
);

export const leads = pgTable(
  "leads",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    customerId: uuid("customer_id").references(() => customers.id),
    title: text("title").notNull(),
    serviceCategory: text("service_category"),
    stageKey: text("stage_key").notNull().default("new"),
    status: text("status").$type<"open" | "won" | "lost">().notNull().default("open"),
    valueCents: cents("value_cents"),
    probability: integer("probability").notNull().default(10),
    expectedCloseOn: date("expected_close_on"),
    nextFollowUpAt: tz("next_follow_up_at"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    source: text("source").notNull().default("manual"),
    campaign: text("campaign"),
    utm: jsonb("utm").$type<Record<string, string>>().notNull().default({}),
    lostReason: text("lost_reason"),
    score: integer("score").notNull().default(0),
    notes: text("notes"),
    estimateId: uuid("estimate_id"),
    stageChangedAt: tz("stage_changed_at").notNull().defaultNow(),
    isSample: sample(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("leads_org_stage").on(t.orgId, t.stageKey), index("leads_customer").on(t.customerId)],
);

export const activities = pgTable(
  "activities",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    customerId: uuid("customer_id").references(() => customers.id),
    leadId: uuid("lead_id").references(() => leads.id),
    estimateId: uuid("estimate_id"),
    jobId: uuid("job_id"),
    type: text("type").notNull(),
    summary: text("summary").notNull(),
    body: text("body"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    userId: uuid("user_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("activities_customer").on(t.customerId, t.createdAt), index("activities_lead").on(t.leadId)],
);

export const savedViews = pgTable("saved_views", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  module: text("module").notNull(),
  name: text("name").notNull(),
  query: text("query").notNull(),
  createdAt: createdAt(),
});

/* ──────────────────────────── Catalog & pricing ──────────────────────────── */

export const serviceCategories = pgTable(
  "service_categories",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    isEnabled: boolean("is_enabled").notNull().default(true),
  },
  (t) => [uniqueIndex("service_categories_org_key").on(t.orgId, t.key)],
);

export const services = pgTable(
  "services",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    categoryId: uuid("category_id").notNull().references(() => serviceCategories.id),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    shortDescription: text("short_description"),
    description: text("description"),
    isEnabled: boolean("is_enabled").notNull().default(true),
    showOnWebsite: boolean("show_on_website").notNull().default(true),
    pricingMode: text("pricing_mode").$type<"automotive" | "architectural" | "flat" | "quote">().notNull().default("quote"),
    flatPriceCents: cents("flat_price_cents"),
    durationMin: integer("duration_min").notNull().default(60),
    taxable: boolean("taxable").notNull().default(true),
    requiredSkill: text("required_skill"),
    position: integer("position").notNull().default(0),
  },
  (t) => [uniqueIndex("services_org_slug").on(t.orgId, t.slug)],
);

export const filmManufacturers = pgTable("film_manufacturers", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  website: text("website"),
  isVerifiedPartner: boolean("is_verified_partner").notNull().default(false),
  notes: text("notes"),
  isSample: sample(),
});

export type FilmSpecs = {
  uvRejectionPct?: number | null;
  irRejectionPct?: number | null;
  tserPct?: number | null;
  glareReductionPct?: number | null;
  vlrPct?: number | null;
};

export const filmProducts = pgTable("film_products", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  manufacturerId: uuid("manufacturer_id").references(() => filmManufacturers.id),
  brand: text("brand"),
  series: text("series"),
  name: text("name").notNull(),
  technology: text("technology")
    .$type<"dyed" | "carbon" | "ceramic" | "ir_ceramic" | "solar" | "security" | "decorative" | "privacy" | "anti_graffiti" | "ppf">()
    .notNull(),
  application: text("application").$type<"automotive" | "architectural" | "both">().notNull().default("automotive"),
  tier: text("tier").$type<"good" | "better" | "best">(),
  vltOptions: jsonb("vlt_options").$type<number[]>().notNull().default([]),
  specs: jsonb("specs").$type<FilmSpecs>().notNull().default({}),
  specSource: text("spec_source"),
  specVerified: boolean("spec_verified").notNull().default(false),
  colorNotes: text("color_notes"),
  rollWidthsIn: jsonb("roll_widths_in").$type<number[]>().notNull().default([]),
  rollLengthFt: integer("roll_length_ft"),
  costPerLinearFtCents: cents("cost_per_linear_ft_cents"),
  priceAdjustBps: integer("price_adjust_bps").notNull().default(0),
  pricePerSqftCents: cents("price_per_sqft_cents"),
  warrantyLabel: text("warranty_label"),
  warrantyMonths: integer("warranty_months"),
  warrantyTerms: text("warranty_terms"),
  installNotes: text("install_notes"),
  specSheetUrl: text("spec_sheet_url"),
  supplierId: uuid("supplier_id").references((): AnyPgColumn => suppliers.id),
  sku: text("sku"),
  barcode: text("barcode"),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  isSample: sample(),
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
});

export const coveragePrices = pgTable(
  "coverage_prices",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    vehicleClassId: uuid("vehicle_class_id").notNull().references(() => vehicleClasses.id),
    coverageKey: text("coverage_key").notNull(),
    priceCents: cents("price_cents"),
    removalPriceCents: cents("removal_price_cents"),
    laborMinutes: integer("labor_minutes").notNull().default(30),
  },
  (t) => [unique("coverage_prices_scope").on(t.orgId, t.locationId, t.vehicleClassId, t.coverageKey).nullsNotDistinct()],
);

export const packages = pgTable("packages", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  coverageKeys: jsonb("coverage_keys").$type<string[]>().notNull().default([]),
  discountCents: cents("discount_cents"),
  isFeatured: boolean("is_featured").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  position: integer("position").notNull().default(0),
});

export const fleetPriceOverrides = pgTable("fleet_price_overrides", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  fleetAccountId: uuid("fleet_account_id").notNull().references(() => fleetAccounts.id, { onDelete: "cascade" }),
  vehicleClassId: uuid("vehicle_class_id").notNull().references(() => vehicleClasses.id),
  coverageKey: text("coverage_key").notNull(),
  priceCents: cents("price_cents"),
});

export const discounts = pgTable(
  "discounts",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    kind: text("kind").$type<"percent" | "fixed">().notNull(),
    value: integer("value").notNull(),
    minSubtotalCents: cents("min_subtotal_cents"),
    startsAt: tz("starts_at"),
    endsAt: tz("ends_at"),
    maxRedemptions: integer("max_redemptions"),
    redemptions: integer("redemptions").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("discounts_org_code").on(t.orgId, t.code)],
);

/* ───────────────────────────────── Sales ───────────────────────────────── */

export type EstimateStatus = "draft" | "sent" | "viewed" | "accepted" | "declined" | "expired" | "superseded" | "converted";

export const estimates = pgTable(
  "estimates",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    number: text("number").notNull(),
    kind: text("kind").$type<"automotive" | "architectural" | "manual">().notNull(),
    status: text("status").$type<EstimateStatus>().notNull().default("draft"),
    customerId: uuid("customer_id").notNull().references(() => customers.id),
    leadId: uuid("lead_id").references(() => leads.id),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id),
    propertyId: uuid("property_id").references(() => properties.id),
    fleetAccountId: uuid("fleet_account_id").references(() => fleetAccounts.id),
    title: text("title").notNull(),
    currentVersion: integer("current_version").notNull().default(1),
    validUntil: tz("valid_until"),
    selectedOptionId: uuid("selected_option_id"),
    subtotalCents: cents("subtotal_cents"),
    discountCents: cents("discount_cents"),
    taxCents: cents("tax_cents"),
    totalCents: cents("total_cents"),
    depositCents: cents("deposit_cents"),
    durationMin: integer("duration_min").notNull().default(0),
    input: jsonb("input").$type<Record<string, unknown>>().notNull().default({}),
    requiresReview: boolean("requires_review").notNull().default(false),
    reviewReason: text("review_reason"),
    notesCustomer: text("notes_customer"),
    notesInternal: text("notes_internal"),
    terms: text("terms"),
    source: text("source").notNull().default("staff"),
    sentAt: tz("sent_at"),
    viewedAt: tz("viewed_at"),
    acceptedAt: tz("accepted_at"),
    declinedAt: tz("declined_at"),
    convertedAt: tz("converted_at"),
    createdBy: uuid("created_by").references(() => users.id),
    isSample: sample(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("estimates_org_number").on(t.orgId, t.number), index("estimates_customer").on(t.customerId), index("estimates_status").on(t.orgId, t.status)],
);

export const estimateVersions = pgTable(
  "estimate_versions",
  {
    id: id(),
    estimateId: uuid("estimate_id").notNull().references(() => estimates.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    totalCents: cents("total_cents"),
    reason: text("reason"),
    lockedAt: tz("locked_at"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("estimate_versions_unique").on(t.estimateId, t.version)],
);

export const estimateOptions = pgTable("estimate_options", {
  id: id(),
  estimateId: uuid("estimate_id").notNull().references(() => estimates.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  filmProductId: uuid("film_product_id").references(() => filmProducts.id),
  isRecommended: boolean("is_recommended").notNull().default(false),
  position: integer("position").notNull().default(0),
  subtotalCents: cents("subtotal_cents"),
  discountCents: cents("discount_cents"),
  taxCents: cents("tax_cents"),
  totalCents: cents("total_cents"),
  depositCents: cents("deposit_cents"),
  durationMin: integer("duration_min").notNull().default(0),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
});

export const estimateItems = pgTable("estimate_items", {
  id: id(),
  estimateId: uuid("estimate_id").notNull().references(() => estimates.id, { onDelete: "cascade" }),
  optionId: uuid("option_id").notNull().references(() => estimateOptions.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  kind: text("kind").notNull(),
  description: text("description").notNull(),
  quantity: doublePrecision("quantity").notNull().default(1),
  unitPriceCents: integer("unit_price_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  taxable: boolean("taxable").notNull().default(true),
  coverageKey: text("coverage_key"),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  position: integer("position").notNull().default(0),
});

export const estimateApprovals = pgTable("estimate_approvals", {
  id: id(),
  estimateId: uuid("estimate_id").notNull().references(() => estimates.id),
  version: integer("version").notNull(),
  optionId: uuid("option_id").notNull().references(() => estimateOptions.id),
  signerName: text("signer_name").notNull(),
  signerEmail: text("signer_email"),
  signatureKind: text("signature_kind").$type<"typed" | "drawn">().notNull(),
  signatureData: text("signature_data").notNull(),
  termsSnapshot: text("terms_snapshot"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  acceptedAt: tz("accepted_at").notNull().defaultNow(),
});

export const accessTokens = pgTable(
  "access_tokens",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    tokenHash: text("token_hash").notNull(),
    scope: text("scope")
      .$type<"estimate" | "invoice" | "booking" | "warranty" | "portal_login" | "password_reset" | "review" | "unsubscribe">()
      .notNull(),
    entityId: uuid("entity_id"),
    customerId: uuid("customer_id").references(() => customers.id),
    userId: uuid("user_id").references(() => users.id),
    expiresAt: tz("expires_at").notNull(),
    singleUse: boolean("single_use").notNull().default(false),
    usedAt: tz("used_at"),
    revokedAt: tz("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("access_tokens_hash").on(t.tokenHash)],
);

/* ─────────────────────────────── Scheduling ─────────────────────────────── */

export const installationBays = pgTable("installation_bays", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  name: text("name").notNull(),
  capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
  isActive: boolean("is_active").notNull().default(true),
  position: integer("position").notNull().default(0),
});

export type AppointmentStatus =
  | "hold"
  | "pending_deposit"
  | "confirmed"
  | "checked_in"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show"
  | "expired";

export const appointments = pgTable(
  "appointments",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").notNull().references(() => locations.id),
    kind: text("kind").$type<"install" | "consultation" | "site_inspection" | "warranty_inspection" | "mobile_install">().notNull().default("install"),
    status: text("status").$type<AppointmentStatus>().notNull().default("confirmed"),
    customerId: uuid("customer_id").references(() => customers.id),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id),
    propertyId: uuid("property_id").references(() => properties.id),
    estimateId: uuid("estimate_id").references(() => estimates.id),
    jobId: uuid("job_id"),
    leadId: uuid("lead_id").references(() => leads.id),
    bayId: uuid("bay_id").references(() => installationBays.id),
    technicianId: uuid("technician_id").references(() => users.id),
    startsAt: tz("starts_at").notNull(),
    endsAt: tz("ends_at").notNull(),
    holdExpiresAt: tz("hold_expires_at"),
    title: text("title").notNull(),
    notes: text("notes"),
    isMobile: boolean("is_mobile").notNull().default(false),
    address: text("address"),
    depositCents: cents("deposit_cents"),
    createdVia: text("created_via").$type<"web" | "staff" | "portal" | "partner">().notNull().default("staff"),
    cancelReason: text("cancel_reason"),
    cancelledAt: tz("cancelled_at"),
    reminderSentAt: tz("reminder_sent_at"),
    isSample: sample(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("appointments_location_time").on(t.locationId, t.startsAt),
    index("appointments_customer").on(t.customerId),
    check("appointments_time_order", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

export const waitlistEntries = pgTable("waitlist_entries", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  customerId: uuid("customer_id").references(() => customers.id),
  service: text("service").notNull(),
  preferredDates: text("preferred_dates"),
  notes: text("notes"),
  status: text("status").$type<"waiting" | "offered" | "booked" | "removed">().notNull().default("waiting"),
  createdAt: createdAt(),
});

/* ────────────────────────────────── Jobs ────────────────────────────────── */

export type JobStatus =
  | "pending"
  | "awaiting_deposit"
  | "scheduled"
  | "checked_in"
  | "inspection_complete"
  | "ready_for_production"
  | "tint_removal"
  | "preparation"
  | "installation"
  | "quality_inspection"
  | "correction_required"
  | "completed"
  | "ready_for_pickup"
  | "delivered"
  | "closed"
  | "cancelled";

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").notNull().references(() => locations.id),
    number: text("number").notNull(),
    kind: text("kind").$type<"automotive" | "architectural" | "warranty">().notNull(),
    status: text("status").$type<JobStatus>().notNull().default("pending"),
    priority: text("priority").$type<"normal" | "rush">().notNull().default("normal"),
    customerId: uuid("customer_id").notNull().references(() => customers.id),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id),
    propertyId: uuid("property_id").references(() => properties.id),
    estimateId: uuid("estimate_id").references(() => estimates.id),
    estimateVersion: integer("estimate_version"),
    appointmentId: uuid("appointment_id").references(() => appointments.id),
    fleetAccountId: uuid("fleet_account_id").references(() => fleetAccounts.id),
    warrantyClaimId: uuid("warranty_claim_id"),
    title: text("title").notNull(),
    instructions: text("instructions"),
    coverage: jsonb("coverage").$type<string[]>().notNull().default([]),
    filmProductId: uuid("film_product_id").references(() => filmProducts.id),
    vlt: integer("vlt"),
    bayId: uuid("bay_id").references(() => installationBays.id),
    scheduledStart: tz("scheduled_start"),
    scheduledEnd: tz("scheduled_end"),
    estimatedLaborMin: integer("estimated_labor_min").notNull().default(0),
    actualLaborMin: integer("actual_labor_min").notNull().default(0),
    estimatedMaterialCents: cents("estimated_material_cents"),
    actualMaterialCents: cents("actual_material_cents"),
    laborCostCents: cents("labor_cost_cents"),
    priceTotalCents: cents("price_total_cents"),
    poNumber: text("po_number"),
    customerNotes: text("customer_notes"),
    internalNotes: text("internal_notes"),
    startedAt: tz("started_at"),
    completedAt: tz("completed_at"),
    deliveredAt: tz("delivered_at"),
    closedAt: tz("closed_at"),
    isSample: sample(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("jobs_org_number").on(t.orgId, t.number), index("jobs_status").on(t.orgId, t.status), index("jobs_customer").on(t.customerId)],
);

export const jobAssignments = pgTable(
  "job_assignments",
  {
    jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id),
    role: text("role").$type<"lead" | "installer" | "sales">().notNull().default("installer"),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.userId] })],
);

export const jobItems = pgTable("job_items", {
  id: id(),
  jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  coverageKey: text("coverage_key"),
  filmProductId: uuid("film_product_id").references(() => filmProducts.id),
  quantity: doublePrecision("quantity").notNull().default(1),
  unitPriceCents: integer("unit_price_cents").notNull().default(0),
  totalCents: integer("total_cents").notNull().default(0),
  isComplete: boolean("is_complete").notNull().default(false),
  position: integer("position").notNull().default(0),
});

export const jobStatusHistory = pgTable("job_status_history", {
  id: id(),
  jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  userId: uuid("user_id").references(() => users.id),
  reason: text("reason"),
  isOverride: boolean("is_override").notNull().default(false),
  createdAt: createdAt(),
});

export const changeOrders = pgTable("change_orders", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").$type<"pending" | "approved" | "declined">().notNull().default("pending"),
  requestedBy: uuid("requested_by").references(() => users.id),
  approvedByName: text("approved_by_name"),
  approvedAt: tz("approved_at"),
  createdAt: createdAt(),
});

export const inspectionTemplates = pgTable("inspection_templates", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  kind: text("kind").$type<"checkin" | "qc">().notNull(),
  appliesTo: text("applies_to").$type<"automotive" | "architectural">().notNull(),
  items: jsonb("items").$type<{ key: string; label: string; required: boolean }[]>().notNull().default([]),
  isActive: boolean("is_active").notNull().default(true),
});

export const inspections = pgTable("inspections", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  templateId: uuid("template_id").references(() => inspectionTemplates.id),
  kind: text("kind").$type<"checkin" | "qc">().notNull(),
  status: text("status").$type<"pending" | "passed" | "failed" | "overridden">().notNull().default("pending"),
  inspectorId: uuid("inspector_id").references(() => users.id),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  signatureName: text("signature_name"),
  signatureData: text("signature_data"),
  notes: text("notes"),
  overrideReason: text("override_reason"),
  completedAt: tz("completed_at"),
  createdAt: createdAt(),
});

export const inspectionItems = pgTable("inspection_items", {
  id: id(),
  inspectionId: uuid("inspection_id").notNull().references(() => inspections.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  label: text("label").notNull(),
  required: boolean("required").notNull().default(true),
  result: text("result").$type<"pending" | "pass" | "fail" | "na">().notNull().default("pending"),
  note: text("note"),
  correctionTaskId: uuid("correction_task_id"),
  position: integer("position").notNull().default(0),
});

export const timeEntries = pgTable("time_entries", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  startedAt: tz("started_at").notNull(),
  endedAt: tz("ended_at"),
  minutes: integer("minutes"),
  note: text("note"),
  createdAt: createdAt(),
});

export const files = pgTable(
  "files",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    kind: text("kind").$type<"photo" | "document" | "signature" | "receipt">().notNull(),
    stage: text("stage"),
    storagePath: text("storage_path").notNull(),
    filename: text("filename").notNull(),
    mime: text("mime").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    caption: text("caption"),
    visibility: text("visibility").$type<"internal" | "customer">().notNull().default("internal"),
    uploadedBy: uuid("uploaded_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("files_entity").on(t.entityType, t.entityId)],
);

/* ──────────────────────────────── Inventory ──────────────────────────────── */

export const suppliers = pgTable("suppliers", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  contactName: text("contact_name"),
  email: text("email"),
  phone: text("phone"),
  website: text("website"),
  paymentTerms: text("payment_terms"),
  leadTimeDays: integer("lead_time_days").notNull().default(5),
  minOrderCents: cents("min_order_cents"),
  notes: text("notes"),
  isActive: boolean("is_active").notNull().default(true),
  isSample: sample(),
  createdAt: createdAt(),
});

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    kind: text("kind").$type<"film" | "tool" | "chemical" | "consumable" | "accessory" | "part">().notNull(),
    name: text("name").notNull(),
    sku: text("sku").notNull(),
    barcode: text("barcode"),
    unit: text("unit").$type<"ft" | "sqft" | "each" | "oz" | "box">().notNull(),
    filmProductId: uuid("film_product_id").references(() => filmProducts.id),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    unitCostCents: cents("unit_cost_cents"),
    reorderPoint: doublePrecision("reorder_point").notNull().default(0),
    reorderQty: doublePrecision("reorder_qty").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    isSample: sample(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("inventory_items_org_sku").on(t.orgId, t.sku)],
);

export const stockLocations = pgTable("stock_locations", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  name: text("name").notNull(),
});

export const filmRolls = pgTable(
  "film_rolls",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").notNull().references(() => locations.id),
    itemId: uuid("item_id").notNull().references(() => inventoryItems.id),
    stockLocationId: uuid("stock_location_id").references(() => stockLocations.id),
    code: text("code").notNull(),
    widthIn: doublePrecision("width_in").notNull(),
    originalLengthFt: doublePrecision("original_length_ft").notNull(),
    remainingFt: doublePrecision("remaining_ft").notNull(),
    lotNumber: text("lot_number"),
    serialNumber: text("serial_number"),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    purchaseDate: date("purchase_date"),
    costCents: cents("cost_cents"),
    status: text("status").$type<"in_stock" | "in_use" | "depleted" | "damaged" | "returned">().notNull().default("in_stock"),
    isSample: sample(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("film_rolls_org_code").on(t.orgId, t.code), check("film_rolls_remaining_nonneg", sql`${t.remainingFt} >= 0`)],
);

export type InventoryTxnType = "receive" | "consume" | "waste" | "damage" | "return" | "transfer_in" | "transfer_out" | "adjust" | "count";

export const inventoryTransactions = pgTable(
  "inventory_transactions",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").notNull().references(() => locations.id),
    itemId: uuid("item_id").notNull().references(() => inventoryItems.id),
    rollId: uuid("roll_id").references(() => filmRolls.id),
    type: text("type").$type<InventoryTxnType>().notNull(),
    quantity: doublePrecision("quantity").notNull(),
    unitCostCents: cents("unit_cost_cents"),
    totalCostCents: integer("total_cost_cents").notNull().default(0),
    jobId: uuid("job_id").references(() => jobs.id),
    purchaseOrderId: uuid("purchase_order_id"),
    userId: uuid("user_id").references(() => users.id),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("inventory_txn_item").on(t.itemId, t.locationId), index("inventory_txn_job").on(t.jobId)],
);

export const materialReservations = pgTable("material_reservations", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => inventoryItems.id),
  rollId: uuid("roll_id").references(() => filmRolls.id),
  quantity: doublePrecision("quantity").notNull(),
  status: text("status").$type<"active" | "consumed" | "released">().notNull().default("active"),
  createdAt: createdAt(),
});

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").notNull().references(() => locations.id),
    number: text("number").notNull(),
    supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
    status: text("status")
      .$type<"draft" | "pending_approval" | "approved" | "sent" | "partial" | "received" | "cancelled">()
      .notNull()
      .default("draft"),
    expectedOn: date("expected_on"),
    subtotalCents: cents("subtotal_cents"),
    notes: text("notes"),
    supplierInvoiceRef: text("supplier_invoice_ref"),
    createdBy: uuid("created_by").references(() => users.id),
    approvedBy: uuid("approved_by").references(() => users.id),
    approvedAt: tz("approved_at"),
    sentAt: tz("sent_at"),
    isSample: sample(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("purchase_orders_org_number").on(t.orgId, t.number)],
);

export const purchaseOrderItems = pgTable("purchase_order_items", {
  id: id(),
  purchaseOrderId: uuid("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => inventoryItems.id),
  description: text("description").notNull(),
  quantityOrdered: doublePrecision("quantity_ordered").notNull(),
  quantityReceived: doublePrecision("quantity_received").notNull().default(0),
  unitCostCents: integer("unit_cost_cents").notNull(),
  rollWidthIn: doublePrecision("roll_width_in"),
  rollLengthFt: doublePrecision("roll_length_ft"),
});

export const receivingRecords = pgTable("receiving_records", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  purchaseOrderId: uuid("purchase_order_id").notNull().references(() => purchaseOrders.id),
  purchaseOrderItemId: uuid("purchase_order_item_id").notNull().references(() => purchaseOrderItems.id),
  quantity: doublePrecision("quantity").notNull(),
  receivedBy: uuid("received_by").references(() => users.id),
  notes: text("notes"),
  receivedAt: tz("received_at").notNull().defaultNow(),
});

/* ──────────────────────────────── Financial ──────────────────────────────── */

export type InvoiceStatus = "draft" | "sent" | "unpaid" | "partially_paid" | "paid" | "overdue" | "void" | "refunded";

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    number: text("number").notNull(),
    kind: text("kind").$type<"standard" | "deposit" | "final" | "consolidated" | "progress">().notNull().default("standard"),
    status: text("status").$type<InvoiceStatus>().notNull().default("draft"),
    customerId: uuid("customer_id").notNull().references(() => customers.id),
    fleetAccountId: uuid("fleet_account_id").references(() => fleetAccounts.id),
    jobId: uuid("job_id").references(() => jobs.id),
    estimateId: uuid("estimate_id").references(() => estimates.id),
    appointmentId: uuid("appointment_id").references(() => appointments.id),
    poNumber: text("po_number"),
    issuedAt: tz("issued_at"),
    dueAt: tz("due_at"),
    subtotalCents: cents("subtotal_cents"),
    discountCents: cents("discount_cents"),
    taxCents: cents("tax_cents"),
    totalCents: cents("total_cents"),
    paidCents: cents("paid_cents"),
    creditedCents: cents("credited_cents"),
    refundedCents: cents("refunded_cents"),
    notes: text("notes"),
    voidedAt: tz("voided_at"),
    voidReason: text("void_reason"),
    sentAt: tz("sent_at"),
    isSample: sample(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("invoices_org_number").on(t.orgId, t.number),
    index("invoices_customer").on(t.customerId),
    index("invoices_status").on(t.orgId, t.status),
    check("invoices_paid_nonneg", sql`${t.paidCents} >= 0`),
  ],
);

export const invoiceItems = pgTable("invoice_items", {
  id: id(),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  quantity: doublePrecision("quantity").notNull().default(1),
  unitPriceCents: integer("unit_price_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  taxable: boolean("taxable").notNull().default(true),
  jobId: uuid("job_id").references(() => jobs.id),
  position: integer("position").notNull().default(0),
});

export const payments = pgTable(
  "payments",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    customerId: uuid("customer_id").notNull().references(() => customers.id),
    amountCents: integer("amount_cents").notNull(),
    method: text("method").$type<"card" | "cash" | "check" | "terminal" | "ach" | "credit" | "other">().notNull(),
    status: text("status").$type<"pending" | "succeeded" | "failed" | "refunded" | "partially_refunded" | "disputed">().notNull(),
    provider: text("provider").$type<"stripe" | "sandbox" | "manual">().notNull(),
    providerRef: text("provider_ref"),
    idempotencyKey: text("idempotency_key"),
    feeCents: cents("fee_cents"),
    reference: text("reference"),
    notes: text("notes"),
    receivedAt: tz("received_at").notNull().defaultNow(),
    recordedBy: uuid("recorded_by").references(() => users.id),
    isSample: sample(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("payments_provider_ref").on(t.provider, t.providerRef),
    uniqueIndex("payments_idempotency").on(t.idempotencyKey),
    check("payments_amount_positive", sql`${t.amountCents} > 0`),
  ],
);

export const paymentAllocations = pgTable("payment_allocations", {
  id: id(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
  amountCents: integer("amount_cents").notNull(),
  createdAt: createdAt(),
});

export const refunds = pgTable("refunds", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  invoiceId: uuid("invoice_id").references(() => invoices.id),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason").notNull(),
  status: text("status").$type<"pending" | "succeeded" | "failed">().notNull(),
  providerRef: text("provider_ref"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

export const chargebacks = pgTable("chargebacks", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").$type<"open" | "won" | "lost">().notNull().default("open"),
  reason: text("reason"),
  providerRef: text("provider_ref"),
  createdAt: createdAt(),
});

export const creditNotes = pgTable("credit_notes", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  number: text("number").notNull(),
  invoiceId: uuid("invoice_id").references(() => invoices.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

export const checkoutSessions = pgTable(
  "checkout_sessions",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
    provider: text("provider").$type<"stripe" | "sandbox">().notNull(),
    providerSessionId: text("provider_session_id").notNull(),
    amountCents: integer("amount_cents").notNull(),
    status: text("status").$type<"open" | "complete" | "expired">().notNull().default("open"),
    url: text("url"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("checkout_sessions_provider_id").on(t.provider, t.providerSessionId)],
);

export const expenseCategories = pgTable("expense_categories", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
});

export const expenses = pgTable("expenses", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  categoryId: uuid("category_id").notNull().references(() => expenseCategories.id),
  vendor: text("vendor"),
  description: text("description").notNull(),
  amountCents: integer("amount_cents").notNull(),
  incurredOn: date("incurred_on").notNull(),
  paymentMethod: text("payment_method"),
  recurrence: text("recurrence").$type<"none" | "monthly" | "quarterly" | "yearly">().notNull().default("none"),
  receiptFileId: uuid("receipt_file_id").references(() => files.id),
  jobId: uuid("job_id").references(() => jobs.id),
  createdBy: uuid("created_by").references(() => users.id),
  isSample: sample(),
  createdAt: createdAt(),
});

export const commissionRecords = pgTable("commission_records", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  jobId: uuid("job_id").references(() => jobs.id),
  invoiceId: uuid("invoice_id").references(() => invoices.id),
  kind: text("kind").$type<"sales" | "install" | "flat" | "bonus">().notNull(),
  basisCents: cents("basis_cents"),
  rateBps: integer("rate_bps").notNull().default(0),
  amountCents: integer("amount_cents").notNull(),
  period: text("period").notNull(),
  status: text("status").$type<"pending" | "approved" | "exported">().notNull().default("pending"),
  createdAt: createdAt(),
});

export const accountingSync = pgTable(
  "accounting_sync",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    provider: text("provider").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    externalId: text("external_id"),
    status: text("status").$type<"pending" | "synced" | "failed" | "exported">().notNull(),
    error: text("error"),
    syncedAt: tz("synced_at"),
  },
  (t) => [uniqueIndex("accounting_sync_unique").on(t.provider, t.entityType, t.entityId)],
);

/* ──────────────────────────────── Warranty ──────────────────────────────── */

export const warranties = pgTable(
  "warranties",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    number: text("number").notNull(),
    status: text("status").$type<"active" | "void" | "expired">().notNull().default("active"),
    customerId: uuid("customer_id").notNull().references(() => customers.id),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id),
    propertyId: uuid("property_id").references(() => properties.id),
    jobId: uuid("job_id").references(() => jobs.id),
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    locationId: uuid("location_id").references(() => locations.id),
    installerId: uuid("installer_id").references(() => users.id),
    filmProductId: uuid("film_product_id").references(() => filmProducts.id),
    manufacturerName: text("manufacturer_name"),
    productSeries: text("product_series"),
    filmType: text("film_type"),
    vlt: integer("vlt"),
    coverage: jsonb("coverage").$type<string[]>().notNull().default([]),
    lotNumber: text("lot_number"),
    installedOn: date("installed_on").notNull(),
    durationMonths: integer("duration_months"),
    expiresOn: date("expires_on"),
    terms: text("terms"),
    exclusions: text("exclusions"),
    manufacturerRegistrationRef: text("manufacturer_registration_ref"),
    manufacturerRegistrationStatus: text("manufacturer_registration_status").$type<"not_registered" | "manual_pending" | "registered">().notNull().default("not_registered"),
    isSample: sample(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("warranties_org_number").on(t.orgId, t.number), uniqueIndex("warranties_job").on(t.jobId)],
);

export type ClaimStatus =
  | "submitted"
  | "under_review"
  | "inspection_scheduled"
  | "approved"
  | "denied"
  | "awaiting_manufacturer"
  | "replacement_scheduled"
  | "resolved";

export const warrantyClaims = pgTable("warranty_claims", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  number: text("number").notNull(),
  warrantyId: uuid("warranty_id").notNull().references(() => warranties.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  status: text("status").$type<ClaimStatus>().notNull().default("submitted"),
  issueType: text("issue_type").notNull(),
  description: text("description").notNull(),
  decisionNote: text("decision_note"),
  decidedBy: uuid("decided_by").references(() => users.id),
  decidedAt: tz("decided_at"),
  inspectionAppointmentId: uuid("inspection_appointment_id").references(() => appointments.id),
  replacementJobId: uuid("replacement_job_id").references(() => jobs.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const warrantyClaimEvents = pgTable("warranty_claim_events", {
  id: id(),
  claimId: uuid("claim_id").notNull().references(() => warrantyClaims.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  note: text("note"),
  userId: uuid("user_id").references(() => users.id),
  customerVisible: boolean("customer_visible").notNull().default(true),
  createdAt: createdAt(),
});

/* ───────────────────────── Communications & automation ───────────────────────── */

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    customerId: uuid("customer_id").references(() => customers.id),
    leadId: uuid("lead_id").references(() => leads.id),
    jobId: uuid("job_id").references(() => jobs.id),
    subject: text("subject"),
    status: text("status").$type<"open" | "closed">().notNull().default("open"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    unreadCount: integer("unread_count").notNull().default(0),
    followUpAt: tz("follow_up_at"),
    lastMessageAt: tz("last_message_at").notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_customer").on(t.customerId), index("conversations_last").on(t.orgId, t.lastMessageAt)],
);

export type MessageStatus = "received" | "queued" | "sent" | "delivered" | "failed" | "not_configured" | "test_mode" | "blocked_consent";

export const messages = pgTable(
  "messages",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    direction: text("direction").$type<"inbound" | "outbound" | "internal">().notNull(),
    channel: text("channel").$type<"email" | "sms" | "web" | "portal" | "note" | "call">().notNull(),
    category: text("category").$type<"transactional" | "marketing" | "conversational">().notNull().default("conversational"),
    fromAddress: text("from_address"),
    toAddress: text("to_address"),
    subject: text("subject"),
    body: text("body").notNull(),
    status: text("status").$type<MessageStatus>().notNull(),
    provider: text("provider"),
    providerRef: text("provider_ref"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    templateKey: text("template_key"),
    sentBy: uuid("sent_by").references(() => users.id),
    readAt: tz("read_at"),
    createdAt: createdAt(),
  },
  (t) => [index("messages_conversation").on(t.conversationId, t.createdAt), index("messages_provider_ref").on(t.providerRef)],
);

export const messageTemplates = pgTable(
  "message_templates",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    channel: text("channel").$type<"email" | "sms">().notNull(),
    category: text("category").$type<"transactional" | "marketing">().notNull().default("transactional"),
    subject: text("subject"),
    body: text("body").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("message_templates_org_key_channel").on(t.orgId, t.key, t.channel)],
);

export const consentRecords = pgTable(
  "consent_records",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    customerId: uuid("customer_id").notNull().references(() => customers.id),
    channel: text("channel").$type<"email" | "sms">().notNull(),
    purpose: text("purpose").$type<"transactional" | "marketing">().notNull(),
    granted: boolean("granted").notNull(),
    source: text("source").notNull(),
    ip: text("ip"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("consent_customer").on(t.customerId, t.channel, t.purpose)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    userId: uuid("user_id").references(() => users.id),
    roleKey: text("role_key"),
    locationId: uuid("location_id").references(() => locations.id),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    level: text("level").$type<"info" | "success" | "warning" | "critical">().notNull().default("info"),
    readAt: tz("read_at"),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user").on(t.userId, t.readAt)],
);

export type AutomationStep = { type: string; delayMinutes: number; params: Record<string, unknown> };
export type AutomationCondition = { field: string; op: "eq" | "neq" | "gt" | "lt" | "exists" | "in"; value?: unknown };

export const automations = pgTable(
  "automations",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    triggerEvent: text("trigger_event").notNull(),
    conditions: jsonb("conditions").$type<AutomationCondition[]>().notNull().default([]),
    steps: jsonb("steps").$type<AutomationStep[]>().notNull().default([]),
    cancelOn: jsonb("cancel_on").$type<string[]>().notNull().default([]),
    isActive: boolean("is_active").notNull().default(true),
    isLive: boolean("is_live").notNull().default(false),
    runCount: integer("run_count").notNull().default(0),
    lastRunAt: tz("last_run_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("automations_org_key").on(t.orgId, t.key)],
);

export const domainEvents = pgTable(
  "domain_events",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    type: text("type").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    actorId: uuid("actor_id"),
    createdAt: createdAt(),
  },
  (t) => [index("domain_events_type").on(t.orgId, t.type, t.createdAt), index("domain_events_entity").on(t.entityType, t.entityId)],
);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    automationId: uuid("automation_id").notNull().references(() => automations.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").notNull().references(() => domainEvents.id),
    entityKey: text("entity_key").notNull(),
    status: text("status").$type<"running" | "completed" | "failed" | "cancelled" | "skipped">().notNull().default("running"),
    stepsTotal: integer("steps_total").notNull().default(0),
    stepsDone: integer("steps_done").notNull().default(0),
    isTest: boolean("is_test").notNull().default(false),
    error: text("error"),
    createdAt: createdAt(),
    finishedAt: tz("finished_at"),
  },
  (t) => [uniqueIndex("automation_runs_once").on(t.automationId, t.eventId), index("automation_runs_entity").on(t.entityKey, t.status)],
);

export const backgroundJobs = pgTable(
  "background_jobs",
  {
    id: id(),
    orgId: uuid("org_id").references(() => organizations.id),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    runAt: tz("run_at").notNull().defaultNow(),
    status: text("status").$type<"queued" | "running" | "succeeded" | "failed" | "cancelled">().notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    lastError: text("last_error"),
    lockedAt: tz("locked_at"),
    idempotencyKey: text("idempotency_key"),
    automationRunId: uuid("automation_run_id").references(() => automationRuns.id, { onDelete: "cascade" }),
    stepIndex: integer("step_index"),
    result: jsonb("result").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
    finishedAt: tz("finished_at"),
  },
  (t) => [uniqueIndex("background_jobs_idem").on(t.idempotencyKey), index("background_jobs_due").on(t.status, t.runAt)],
);

export const integrationConfigs = pgTable(
  "integration_configs",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    provider: text("provider").notNull(),
    isEnabled: boolean("is_enabled").notNull().default(false),
    mode: text("mode").$type<"sandbox" | "live">().notNull().default("sandbox"),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").$type<"not_configured" | "connected" | "error" | "disabled">().notNull().default("not_configured"),
    lastCheckedAt: tz("last_checked_at"),
    lastError: text("last_error"),
  },
  (t) => [uniqueIndex("integration_configs_org_provider").on(t.orgId, t.provider)],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status").$type<"received" | "processed" | "failed" | "ignored">().notNull().default("received"),
    error: text("error"),
    receivedAt: tz("received_at").notNull().defaultNow(),
    processedAt: tz("processed_at"),
  },
  (t) => [uniqueIndex("webhook_events_unique").on(t.provider, t.eventId)],
);

/* ──────────────────────────── Marketing & CMS ──────────────────────────── */

export const campaigns = pgTable("campaigns", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  channel: text("channel").$type<"email" | "sms">().notNull(),
  kind: text("kind").notNull().default("promotional"),
  status: text("status").$type<"draft" | "approved" | "scheduled" | "sending" | "sent" | "cancelled">().notNull().default("draft"),
  segment: jsonb("segment").$type<Record<string, unknown>>().notNull().default({}),
  subject: text("subject"),
  body: text("body").notNull(),
  scheduledAt: tz("scheduled_at"),
  approvedBy: uuid("approved_by").references(() => users.id),
  approvedAt: tz("approved_at"),
  sentAt: tz("sent_at"),
  costCents: cents("cost_cents"),
  utmCampaign: text("utm_campaign"),
  discountId: uuid("discount_id").references(() => discounts.id),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

export const campaignRecipients = pgTable(
  "campaign_recipients",
  {
    id: id(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").notNull().references(() => customers.id),
    status: text("status").$type<"pending" | "sent" | "failed" | "skipped_consent" | "not_configured" | "test_mode">().notNull().default("pending"),
    messageId: uuid("message_id").references(() => messages.id),
    sentAt: tz("sent_at"),
    clickedAt: tz("clicked_at"),
    convertedAt: tz("converted_at"),
    revenueCents: cents("revenue_cents"),
    error: text("error"),
  },
  (t) => [uniqueIndex("campaign_recipients_unique").on(t.campaignId, t.customerId)],
);

export const referrals = pgTable("referrals", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  referrerCustomerId: uuid("referrer_customer_id").notNull().references(() => customers.id),
  referredCustomerId: uuid("referred_customer_id").references(() => customers.id),
  referredLeadId: uuid("referred_lead_id").references(() => leads.id),
  code: text("code").notNull(),
  status: text("status").$type<"pending" | "converted" | "rewarded">().notNull().default("pending"),
  rewardCents: cents("reward_cents"),
  createdAt: createdAt(),
});

export type CmsSection = { id: string; type: string; props: Record<string, unknown> };

export const cmsPages = pgTable(
  "cms_pages",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    kind: text("kind").$type<"system" | "custom" | "service" | "location" | "service_area" | "legal">().notNull().default("custom"),
    status: text("status").$type<"draft" | "published">().notNull().default("draft"),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    ogImage: text("og_image"),
    sections: jsonb("sections").$type<CmsSection[]>().notNull().default([]),
    draftSections: jsonb("draft_sections").$type<CmsSection[]>(),
    showInNav: boolean("show_in_nav").notNull().default(false),
    navLabel: text("nav_label"),
    navPosition: integer("nav_position").notNull().default(0),
    requiresLegalReview: boolean("requires_legal_review").notNull().default(false),
    publishedAt: tz("published_at"),
    updatedBy: uuid("updated_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("cms_pages_org_slug").on(t.orgId, t.slug)],
);

export const blogPosts = pgTable(
  "blog_posts",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    excerpt: text("excerpt"),
    body: text("body").notNull(),
    coverImage: text("cover_image"),
    authorName: text("author_name"),
    status: text("status").$type<"draft" | "published">().notNull().default("draft"),
    publishedAt: tz("published_at"),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    isSample: sample(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("blog_posts_org_slug").on(t.orgId, t.slug)],
);

export const mediaAssets = pgTable("media_assets", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  folder: text("folder").notNull().default("general"),
  filename: text("filename").notNull(),
  url: text("url").notNull(),
  alt: text("alt").notNull().default(""),
  mime: text("mime").notNull(),
  width: integer("width"),
  height: integer("height"),
  sizeBytes: integer("size_bytes").notNull().default(0),
  license: text("license"),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  createdAt: createdAt(),
});

export const faqs = pgTable("faqs", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  category: text("category").notNull().default("general"),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  position: integer("position").notNull().default(0),
  isPublished: boolean("is_published").notNull().default(true),
  approvedForAssistant: boolean("approved_for_assistant").notNull().default(true),
});

export const testimonials = pgTable("testimonials", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  authorName: text("author_name").notNull(),
  body: text("body").notNull(),
  rating: integer("rating"),
  source: text("source").notNull().default("direct"),
  sourceUrl: text("source_url"),
  customerId: uuid("customer_id").references(() => customers.id),
  jobId: uuid("job_id").references(() => jobs.id),
  status: text("status").$type<"pending" | "approved" | "hidden">().notNull().default("pending"),
  isVerified: boolean("is_verified").notNull().default(false),
  isSample: sample(),
  approvedBy: uuid("approved_by").references(() => users.id),
  approvedAt: tz("approved_at"),
  createdAt: createdAt(),
});

export const galleryItems = pgTable("gallery_items", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  title: text("title").notNull(),
  category: text("category").$type<"automotive" | "residential" | "commercial">().notNull(),
  imageUrl: text("image_url").notNull(),
  beforeImageUrl: text("before_image_url"),
  alt: text("alt").notNull().default(""),
  caption: text("caption"),
  isPublished: boolean("is_published").notNull().default(true),
  isSample: sample(),
  position: integer("position").notNull().default(0),
});

export const redirects = pgTable(
  "redirects",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    fromPath: text("from_path").notNull(),
    toPath: text("to_path").notNull(),
    statusCode: integer("status_code").notNull().default(301),
    isActive: boolean("is_active").notNull().default(true),
    hits: integer("hits").notNull().default(0),
  },
  (t) => [uniqueIndex("redirects_org_from").on(t.orgId, t.fromPath)],
);

export const announcements = pgTable("announcements", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  message: text("message").notNull(),
  linkLabel: text("link_label"),
  linkUrl: text("link_url"),
  isActive: boolean("is_active").notNull().default(false),
  startsAt: tz("starts_at"),
  endsAt: tz("ends_at"),
});

export const serviceAreas = pgTable("service_areas", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  isPublished: boolean("is_published").notNull().default(false),
});

export const tintLawGuidance = pgTable("tint_law_guidance", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  jurisdiction: text("jurisdiction").notNull(),
  summary: text("summary").notNull(),
  frontSideVlt: integer("front_side_vlt"),
  rearSideVlt: integer("rear_side_vlt"),
  rearWindowVlt: integer("rear_window_vlt"),
  windshieldRule: text("windshield_rule"),
  sourceUrl: text("source_url"),
  effectiveOn: date("effective_on"),
  verifiedBy: text("verified_by"),
  verifiedAt: tz("verified_at"),
  status: text("status").$type<"draft" | "published">().notNull().default("draft"),
});

/* ─────────────────────────────── Reputation ─────────────────────────────── */

export const feedback = pgTable("feedback", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  jobId: uuid("job_id").references(() => jobs.id),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  status: text("status").$type<"new" | "reviewed" | "complaint_open" | "resolved">().notNull().default("new"),
  responseDraft: text("response_draft"),
  resolutionNote: text("resolution_note"),
  resolvedBy: uuid("resolved_by").references(() => users.id),
  resolvedAt: tz("resolved_at"),
  canPublish: boolean("can_publish").notNull().default(false),
  createdAt: createdAt(),
});

export const reviewInvitations = pgTable("review_invitations", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  jobId: uuid("job_id").references(() => jobs.id),
  channel: text("channel").$type<"email" | "sms">().notNull(),
  status: text("status").$type<"scheduled" | "sent" | "not_configured" | "test_mode" | "skipped_consent">().notNull(),
  reviewUrl: text("review_url"),
  sentAt: tz("sent_at"),
  createdAt: createdAt(),
});

/* ─────────────────────────── System administration ─────────────────────────── */

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    parentId: uuid("parent_id").references((): AnyPgColumn => tasks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    priority: text("priority").$type<"low" | "normal" | "high" | "urgent">().notNull().default("normal"),
    status: text("status").$type<"todo" | "in_progress" | "done" | "cancelled">().notNull().default("todo"),
    department: text("department"),
    dueAt: tz("due_at"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    relatedType: text("related_type"),
    relatedId: uuid("related_id"),
    recurrence: text("recurrence").$type<"none" | "daily" | "weekly" | "monthly">().notNull().default("none"),
    createdBy: uuid("created_by").references(() => users.id),
    completedAt: tz("completed_at"),
    isSample: sample(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("tasks_assignee").on(t.assignedTo, t.status), index("tasks_related").on(t.relatedType, t.relatedId)],
);

export const taskComments = pgTable("task_comments", {
  id: id(),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    userId: uuid("user_id").references(() => users.id),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    summary: text("summary").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    reason: text("reason"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_entity").on(t.entityType, t.entityId), index("audit_logs_org_time").on(t.orgId, t.createdAt)],
);

export const aiLogs = pgTable("ai_logs", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").references(() => users.id),
  surface: text("surface").$type<"internal" | "public">().notNull(),
  prompt: text("prompt").notNull(),
  intent: text("intent"),
  tools: jsonb("tools").$type<string[]>().notNull().default([]),
  response: text("response").notNull(),
  provider: text("provider").notNull().default("rules"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  costCents: integer("cost_cents").notNull().default(0),
  createdAt: createdAt(),
});

export const dataJobs = pgTable("data_jobs", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  kind: text("kind").$type<"import" | "export">().notNull(),
  entity: text("entity").notNull(),
  status: text("status").$type<"completed" | "failed" | "partial">().notNull(),
  filename: text("filename"),
  rowsTotal: integer("rows_total").notNull().default(0),
  rowsOk: integer("rows_ok").notNull().default(0),
  rowsFailed: integer("rows_failed").notNull().default(0),
  errors: jsonb("errors").$type<string[]>().notNull().default([]),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});
