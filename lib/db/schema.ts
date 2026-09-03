import {
  pgTable,
  pgEnum,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  uniqueIndex,
  index,
  date,
  time,
  smallint,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const userRoleEnum = pgEnum("user_role", [
  "owner",
  "manager",
  "sales",
  "front_desk",
  "installer",
  "customer",
]);

export const leadStatusEnum = pgEnum("lead_status", [
  "new",
  "contacted",
  "quote_sent",
  "follow_up",
  "booked",
  "checked_in",
  "in_progress",
  "ready_for_pickup",
  "completed",
  "lost",
]);

export const quoteStatusEnum = pgEnum("quote_status", [
  "draft",
  "started",
  "sent",
  "viewed",
  "accepted",
  "declined",
  "expired",
  "abandoned",
]);

export const appointmentStatusEnum = pgEnum("appointment_status", [
  "scheduled",
  "confirmed",
  "checked_in",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
]);

export const jobStatusEnum = pgEnum("job_status", [
  "pending",
  "checked_in",
  "in_progress",
  "qc",
  "ready",
  "completed",
  "cancelled",
]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "succeeded",
  "failed",
  "refunded",
  "manual",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "stripe",
  "cash",
  "card_terminal",
  "check",
  "other",
]);

export const messageChannelEnum = pgEnum("message_channel", ["sms", "email"]);
export const messageDirectionEnum = pgEnum("message_direction", [
  "inbound",
  "outbound",
  "internal",
]);
export const messageStatusEnum = pgEnum("message_status", [
  "queued",
  "sent",
  "delivered",
  "failed",
  "not_configured",
]);

export const automationRunStatusEnum = pgEnum("automation_run_status", [
  "pending",
  "running",
  "succeeded",
  "failed",
  "skipped",
  "cancelled",
  "not_configured",
]);

export const taskStatusEnum = pgEnum("task_status", [
  "open",
  "in_progress",
  "done",
  "cancelled",
]);
export const taskPriorityEnum = pgEnum("task_priority", [
  "low",
  "normal",
  "high",
  "urgent",
]);

export const invoiceStatusEnum = pgEnum("invoice_status", [
  "draft",
  "sent",
  "viewed",
  "partial",
  "paid",
  "overdue",
  "void",
]);

export const referralStatusEnum = pgEnum("referral_status", [
  "invited",
  "signed_up",
  "booked",
  "converted",
  "rewarded",
  "expired",
]);

export const inventoryTxTypeEnum = pgEnum("inventory_tx_type", [
  "receive",
  "use",
  "adjust",
  "waste",
]);

export const coverageEnum = pgEnum("coverage_type", [
  "full_vehicle",
  "rear_half",
  "rear_windshield_only",
  "front_two",
  "custom",
]);

export const depositTypeEnum = pgEnum("deposit_type", ["none", "flat", "percentage"]);

export const preferredCommEnum = pgEnum("preferred_comm", ["sms", "email", "phone"]);

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    phone: text("phone"),
    passwordHash: text("password_hash"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    role: userRoleEnum("role").notNull().default("customer"),
    active: boolean("active").notNull().default(true),
    customerId: uuid("customer_id"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("profiles_email_idx").on(t.email),
    index("profiles_phone_idx").on(t.phone),
    index("profiles_role_idx").on(t.role),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sessions_token_hash_idx").on(t.tokenHash),
    index("sessions_profile_idx").on(t.profileId),
  ],
);

export const magicLinks = pgTable(
  "magic_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull(),
    purpose: text("purpose").notNull().default("portal"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("magic_links_token_hash_idx").on(t.tokenHash), index("magic_links_email_idx").on(t.email)],
);

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title"),
    skills: jsonb("skills").$type<string[]>().notNull().default([]),
    canInstall: boolean("can_install").notNull().default(false),
    canSell: boolean("can_sell").notNull().default(false),
    preferredBayId: uuid("preferred_bay_id"),
    hireDate: date("hire_date"),
    ...timestamps,
  },
  (t) => [uniqueIndex("employees_profile_idx").on(t.profileId)],
);

export const permissions = pgTable("permissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("permissions_key_idx").on(t.key)]);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    role: userRoleEnum("role").notNull(),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("role_permissions_unique").on(t.role, t.permissionId)],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    phone: text("phone"),
    email: text("email"),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    preferredComm: preferredCommEnum("preferred_comm").notNull().default("sms"),
    marketingOptOut: boolean("marketing_opt_out").notNull().default(false),
    source: text("source"),
    assignedEmployeeId: uuid("assigned_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    lifetimeValueCents: integer("lifetime_value_cents").notNull().default(0),
    noShowCount: integer("no_show_count").notNull().default(0),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("customers_phone_idx").on(t.phone),
    index("customers_email_idx").on(t.email),
    index("customers_name_idx").on(t.lastName, t.firstName),
  ],
);

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    year: integer("year"),
    make: text("make"),
    model: text("model"),
    color: text("color"),
    vin: text("vin"),
    licensePlate: text("license_plate"),
    mileage: integer("mileage"),
    vehicleClassId: uuid("vehicle_class_id"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("vehicles_customer_idx").on(t.customerId),
    index("vehicles_vin_idx").on(t.vin),
    index("vehicles_plate_idx").on(t.licensePlate),
  ],
);

export const leadSources = pgTable("lead_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  active: boolean("active").notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex("lead_sources_slug_idx").on(t.slug)]);

export const pipelineStages = pgTable(
  "pipeline_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    color: text("color"),
    isWon: boolean("is_won").notNull().default(false),
    isLost: boolean("is_lost").notNull().default(false),
    autoAdvanceEvent: text("auto_advance_event"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("pipeline_stages_slug_idx").on(t.slug), index("pipeline_stages_sort_idx").on(t.sortOrder)],
);

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  color: text("color"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("tags_name_idx").on(t.name)]);

export const customerTags = pgTable(
  "customer_tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("customer_tags_unique").on(t.customerId, t.tagId)],
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    phone: text("phone"),
    email: text("email"),
    requestedService: text("requested_service"),
    packageId: uuid("package_id"),
    quoteId: uuid("quote_id"),
    quoteAmountCents: integer("quote_amount_cents"),
    sourceId: uuid("source_id").references(() => leadSources.id, { onDelete: "set null" }),
    source: text("source"),
    campaign: text("campaign"),
    landingPage: text("landing_page"),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmTerm: text("utm_term"),
    utmContent: text("utm_content"),
    assignedEmployeeId: uuid("assigned_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    pipelineStageId: uuid("pipeline_stage_id").references(() => pipelineStages.id, {
      onDelete: "set null",
    }),
    status: leadStatusEnum("status").notNull().default("new"),
    score: integer("score").notNull().default(0),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    followUpStoppedAt: timestamp("follow_up_stopped_at", { withTimezone: true }),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("leads_customer_idx").on(t.customerId),
    index("leads_status_idx").on(t.status),
    index("leads_stage_idx").on(t.pipelineStageId),
    index("leads_phone_idx").on(t.phone),
    index("leads_email_idx").on(t.email),
  ],
);

export const vehicleClasses = pgTable("vehicle_classes", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  windowCountDefault: integer("window_count_default").notNull().default(5),
  active: boolean("active").notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex("vehicle_classes_slug_idx").on(t.slug)]);

export const services = pgTable("services", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  category: text("category").notNull().default("automotive"),
  description: text("description"),
  durationMinutes: integer("duration_minutes").notNull().default(120),
  bufferMinutes: integer("buffer_minutes").notNull().default(15),
  active: boolean("active").notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex("services_slug_idx").on(t.slug)]);

export const packages = pgTable("packages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  filmManufacturer: text("film_manufacturer"),
  filmSeries: text("film_series"),
  shade: text("shade"),
  warrantyYears: integer("warranty_years"),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex("packages_slug_idx").on(t.slug)]);

export const addons = pgTable("addons", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  defaultPriceCents: integer("default_price_cents").notNull().default(0),
  durationMinutes: integer("duration_minutes").notNull().default(0),
  active: boolean("active").notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex("addons_slug_idx").on(t.slug)]);

export const pricingRules = pgTable(
  "pricing_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleClassId: uuid("vehicle_class_id")
      .notNull()
      .references(() => vehicleClasses.id, { onDelete: "cascade" }),
    packageId: uuid("package_id").references(() => packages.id, { onDelete: "cascade" }),
    addonId: uuid("addon_id").references(() => addons.id, { onDelete: "cascade" }),
    coverage: coverageEnum("coverage"),
    priceCents: integer("price_cents").notNull(),
    laborCents: integer("labor_cents").notNull().default(0),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("pricing_rules_lookup_idx").on(t.vehicleClassId, t.packageId, t.coverage),
  ],
);

export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    packageId: uuid("package_id").references(() => packages.id, { onDelete: "set null" }),
    vehicleClassId: uuid("vehicle_class_id").references(() => vehicleClasses.id, {
      onDelete: "set null",
    }),
    coverage: coverageEnum("coverage").notNull().default("full_vehicle"),
    status: quoteStatusEnum("status").notNull().default("draft"),
    year: integer("year"),
    make: text("make"),
    model: text("model"),
    vehicleType: text("vehicle_type"),
    currentTint: text("current_tint"),
    windshield: boolean("windshield").notNull().default(false),
    windshieldStrip: boolean("windshield_strip").notNull().default(false),
    sunroof: boolean("sunroof").notNull().default(false),
    panoramicRoof: boolean("panoramic_roof").notNull().default(false),
    tintRemoval: boolean("tint_removal").notNull().default(false),
    resumeToken: text("resume_token"),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    depositCents: integer("deposit_cents").notNull().default(0),
    notes: text("notes"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    viewedAt: timestamp("viewed_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => profiles.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("quotes_number_idx").on(t.number),
    uniqueIndex("quotes_resume_token_idx").on(t.resumeToken),
    index("quotes_customer_idx").on(t.customerId),
    index("quotes_status_idx").on(t.status),
  ],
);

export const quoteItems = pgTable("quote_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  quoteId: uuid("quote_id")
    .notNull()
    .references(() => quotes.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  label: text("label").notNull(),
  quantity: integer("quantity").notNull().default(1),
  unitPriceCents: integer("unit_price_cents").notNull().default(0),
  totalCents: integer("total_cents").notNull().default(0),
  packageId: uuid("package_id"),
  addonId: uuid("addon_id"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const locations = pgTable("locations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  phone: text("phone"),
  addressLine1: text("address_line1"),
  city: text("city"),
  state: text("state"),
  postalCode: text("postal_code"),
  timezone: text("timezone").notNull().default("America/Chicago"),
  active: boolean("active").notNull().default(true),
  ...timestamps,
});

export const bays = pgTable("bays", {
  id: uuid("id").primaryKey().defaultRandom(),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
});

export const businessHours = pgTable(
  "business_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    dayOfWeek: smallint("day_of_week").notNull(),
    openTime: time("open_time"),
    closeTime: time("close_time"),
    closed: boolean("closed").notNull().default(false),
  },
  (t) => [uniqueIndex("business_hours_unique").on(t.locationId, t.dayOfWeek)],
);

export const holidays = pgTable("holidays", {
  id: uuid("id").primaryKey().defaultRandom(),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  name: text("name").notNull(),
  closed: boolean("closed").notNull().default(true),
});

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    packageId: uuid("package_id").references(() => packages.id, { onDelete: "set null" }),
    bayId: uuid("bay_id").references(() => bays.id, { onDelete: "set null" }),
    installerEmployeeId: uuid("installer_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
    status: appointmentStatusEnum("status").notNull().default("scheduled"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(120),
    bufferMinutes: integer("buffer_minutes").notNull().default(15),
    resumeToken: text("resume_token"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    noShowAt: timestamp("no_show_at", { withTimezone: true }),
    reminder24hSentAt: timestamp("reminder_24h_sent_at", { withTimezone: true }),
    reminder2hSentAt: timestamp("reminder_2h_sent_at", { withTimezone: true }),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("appointments_number_idx").on(t.number),
    index("appointments_starts_idx").on(t.startsAt),
    index("appointments_bay_idx").on(t.bayId, t.startsAt),
    index("appointments_status_idx").on(t.status),
    index("appointments_customer_idx").on(t.customerId),
  ],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    appointmentId: uuid("appointment_id").references(() => appointments.id, {
      onDelete: "set null",
    }),
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    packageId: uuid("package_id").references(() => packages.id, { onDelete: "set null" }),
    bayId: uuid("bay_id").references(() => bays.id, { onDelete: "set null" }),
    installerEmployeeId: uuid("installer_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    status: jobStatusEnum("status").notNull().default("pending"),
    filmManufacturer: text("film_manufacturer"),
    filmSeries: text("film_series"),
    shade: text("shade"),
    coverage: coverageEnum("coverage"),
    scheduledStart: timestamp("scheduled_start", { withTimezone: true }),
    expectedCompletion: timestamp("expected_completion", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    qcAt: timestamp("qc_at", { withTimezone: true }),
    qcById: uuid("qc_by_id").references(() => employees.id, { onDelete: "set null" }),
    priceCents: integer("price_cents").notNull().default(0),
    depositCents: integer("deposit_cents").notNull().default(0),
    balanceCents: integer("balance_cents").notNull().default(0),
    checkInMileage: integer("check_in_mileage"),
    checkInFuel: text("check_in_fuel"),
    checkInCondition: text("check_in_condition"),
    checkInDamage: jsonb("check_in_damage").$type<Record<string, unknown>>(),
    checkInNotes: text("check_in_notes"),
    customerAcknowledgedAt: timestamp("customer_acknowledged_at", { withTimezone: true }),
    readyNotifiedAt: timestamp("ready_notified_at", { withTimezone: true }),
    complaintOpen: boolean("complaint_open").notNull().default(false),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("jobs_number_idx").on(t.number),
    index("jobs_status_idx").on(t.status),
    index("jobs_customer_idx").on(t.customerId),
    index("jobs_installer_idx").on(t.installerEmployeeId),
  ],
);

export const jobChecklistItems = pgTable("job_checklist_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  label: text("label").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  completedById: uuid("completed_by_id").references(() => profiles.id, { onDelete: "set null" }),
}, (t) => [uniqueIndex("job_checklist_unique").on(t.jobId, t.key)]);

export const jobChecklistEvents = pgTable("job_checklist_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => jobChecklistItems.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  profileId: uuid("profile_id").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const jobPhotos = pgTable("job_photos", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("general"),
  storagePath: text("storage_path").notNull(),
  caption: text("caption"),
  uploadedById: uuid("uploaded_by_id").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "set null" }),
    status: invoiceStatusEnum("status").notNull().default("draft"),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    amountPaidCents: integer("amount_paid_cents").notNull().default(0),
    balanceCents: integer("balance_cents").notNull().default(0),
    dueAt: timestamp("due_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("invoices_number_idx").on(t.number),
    index("invoices_customer_idx").on(t.customerId),
    index("invoices_status_idx").on(t.status),
  ],
);

export const invoiceItems = pgTable("invoice_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  quantity: integer("quantity").notNull().default(1),
  unitPriceCents: integer("unit_price_cents").notNull().default(0),
  totalCents: integer("total_cents").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    appointmentId: uuid("appointment_id").references(() => appointments.id, {
      onDelete: "set null",
    }),
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "set null" }),
    amountCents: integer("amount_cents").notNull(),
    method: paymentMethodEnum("method").notNull().default("stripe"),
    status: paymentStatusEnum("status").notNull().default("pending"),
    kind: text("kind").notNull().default("deposit"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    receivedById: uuid("received_by_id").references(() => profiles.id, { onDelete: "set null" }),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("payments_invoice_idx").on(t.invoiceId),
    index("payments_stripe_pi_idx").on(t.stripePaymentIntentId),
    uniqueIndex("payments_stripe_session_idx").on(t.stripeCheckoutSessionId),
  ],
);

export const refunds = pgTable("refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  paymentId: uuid("payment_id")
    .notNull()
    .references(() => payments.id, { onDelete: "cascade" }),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason"),
  stripeRefundId: text("stripe_refund_id"),
  createdById: uuid("created_by_id").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "cascade" }),
    channel: messageChannelEnum("channel").notNull(),
    subject: text("subject"),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [index("conversations_customer_idx").on(t.customerId)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    channel: messageChannelEnum("channel").notNull(),
    direction: messageDirectionEnum("direction").notNull(),
    status: messageStatusEnum("status").notNull().default("queued"),
    toAddress: text("to_address"),
    fromAddress: text("from_address"),
    body: text("body").notNull(),
    internal: boolean("internal").notNull().default(false),
    providerId: text("provider_id"),
    failureReason: text("failure_reason"),
    sentById: uuid("sent_by_id").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("messages_customer_idx").on(t.customerId),
  ],
);

export const templates = pgTable("templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  channel: messageChannelEnum("channel").notNull(),
  subject: text("subject"),
  body: text("body").notNull(),
  active: boolean("active").notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex("templates_slug_channel_idx").on(t.slug, t.channel)]);

export const automations = pgTable("automations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  trigger: text("trigger").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  stopOnEvents: jsonb("stop_on_events").$type<string[]>().notNull().default([]),
  definition: jsonb("definition").$type<Record<string, unknown>>().notNull().default({}),
  ...timestamps,
}, (t) => [uniqueIndex("automations_slug_idx").on(t.slug)]);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    quoteId: uuid("quote_id"),
    appointmentId: uuid("appointment_id"),
    jobId: uuid("job_id"),
    status: automationRunStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    idempotencyKey: text("idempotency_key").notNull(),
    error: text("error"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("automation_runs_idempotency_idx").on(t.idempotencyKey),
    index("automation_runs_status_idx").on(t.status),
  ],
);

export const automationEvents = pgTable("automation_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    description: text("description"),
    ownerEmployeeId: uuid("owner_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    priority: taskPriorityEnum("priority").notNull().default("normal"),
    status: taskStatusEnum("status").notNull().default("open"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("tasks_owner_idx").on(t.ownerEmployeeId),
    index("tasks_status_idx").on(t.status),
    index("tasks_due_idx").on(t.dueAt),
  ],
);

export const notes = pgTable("notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "cascade" }),
  leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  internal: boolean("internal").notNull().default(true),
  createdById: uuid("created_by_id").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  storagePath: text("storage_path").notNull(),
  mimeType: text("mime_type"),
  sizeBytes: integer("size_bytes"),
  uploadedById: uuid("uploaded_by_id").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryItems = pgTable("inventory_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  manufacturer: text("manufacturer").notNull(),
  series: text("series").notNull(),
  shade: text("shade").notNull(),
  widthInches: integer("width_inches").notNull(),
  originalLengthFeet: integer("original_length_feet").notNull(),
  remainingFeet: integer("remaining_feet").notNull(),
  costCentsPerRoll: integer("cost_cents_per_roll").notNull().default(0),
  supplier: text("supplier"),
  reorderPointFeet: integer("reorder_point_feet").notNull().default(20),
  sku: text("sku"),
  active: boolean("active").notNull().default(true),
  ...timestamps,
});

export const inventoryTransactions = pgTable("inventory_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id")
    .notNull()
    .references(() => inventoryItems.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
  type: inventoryTxTypeEnum("type").notNull(),
  feet: integer("feet").notNull(),
  note: text("note"),
  createdById: uuid("created_by_id").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const warranties = pgTable(
  "warranties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    vin: text("vin"),
    filmManufacturer: text("film_manufacturer"),
    filmSeries: text("film_series"),
    shade: text("shade"),
    coverage: coverageEnum("coverage"),
    installerEmployeeId: uuid("installer_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    installDate: date("install_date"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("warranties_number_idx").on(t.number), index("warranties_customer_idx").on(t.customerId)],
);

export const referrals = pgTable("referrals", {
  id: uuid("id").primaryKey().defaultRandom(),
  referrerCustomerId: uuid("referrer_customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  referredCustomerId: uuid("referred_customer_id").references(() => customers.id, {
    onDelete: "set null",
  }),
  referredName: text("referred_name"),
  referredPhone: text("referred_phone"),
  referredEmail: text("referred_email"),
  status: referralStatusEnum("status").notNull().default("invited"),
  rewardCents: integer("reward_cents").notNull().default(0),
  convertedAt: timestamp("converted_at", { withTimezone: true }),
  ...timestamps,
});

export const reviews = pgTable("reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
  rating: integer("rating"),
  body: text("body"),
  source: text("source"),
  requestedAt: timestamp("requested_at", { withTimezone: true }),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  skippedReason: text("skipped_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  trigger: text("trigger").notNull(),
  delayDays: integer("delay_days").notNull().default(0),
  templateId: uuid("template_id").references(() => templates.id, { onDelete: "set null" }),
  enabled: boolean("enabled").notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex("campaigns_slug_idx").on(t.slug)]);

export const campaignEnrollments = pgTable(
  "campaign_enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    status: text("status").notNull().default("active"),
    sendAt: timestamp("send_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("campaign_enrollments_unique").on(t.campaignId, t.customerId, t.jobId)],
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => profiles.id, { onDelete: "set null" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    leadId: uuid("lead_id"),
    quoteId: uuid("quote_id"),
    appointmentId: uuid("appointment_id"),
    jobId: uuid("job_id"),
    invoiceId: uuid("invoice_id"),
    type: text("type").notNull(),
    summary: text("summary").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("activity_logs_customer_idx").on(t.customerId, t.createdAt),
    index("activity_logs_type_idx").on(t.type),
    index("activity_logs_created_idx").on(t.createdAt),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id").references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    href: text("href"),
    kind: text("kind").notNull().default("info"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_profile_idx").on(t.profileId, t.readAt)],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const counters = pgTable("counters", {
  key: text("key").primaryKey(),
  value: integer("value").notNull().default(1000),
});

export const cmsPages = pgTable("cms_pages", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  seoTitle: text("seo_title"),
  seoDescription: text("seo_description"),
  body: jsonb("body").$type<Record<string, unknown>>().notNull().default({}),
  published: boolean("published").notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex("cms_pages_slug_idx").on(t.slug)]);

export const cmsBlocks = pgTable("cms_blocks", {
  id: uuid("id").primaryKey().defaultRandom(),
  pageId: uuid("page_id")
    .notNull()
    .references(() => cmsPages.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  content: jsonb("content").$type<unknown>().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const galleryItems = pgTable("gallery_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  category: text("category").notNull().default("automotive"),
  imagePath: text("image_path").notNull(),
  vehicle: text("vehicle"),
  sortOrder: integer("sort_order").notNull().default(0),
  published: boolean("published").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const faqs = pgTable("faqs", {
  id: uuid("id").primaryKey().defaultRandom(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  published: boolean("published").notNull().default(true),
});

export const reviewDisplay = pgTable("review_display", {
  id: uuid("id").primaryKey().defaultRandom(),
  author: text("author").notNull(),
  rating: integer("rating").notNull().default(5),
  body: text("body").notNull(),
  source: text("source").notNull().default("google"),
  published: boolean("published").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const serviceAreas = pgTable("service_areas", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  city: text("city"),
  state: text("state"),
  published: boolean("published").notNull().default(true),
}, (t) => [uniqueIndex("service_areas_slug_idx").on(t.slug)]);

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  employee: one(employees, { fields: [profiles.id], references: [employees.profileId] }),
  sessions: many(sessions),
}));

export const customersRelations = relations(customers, ({ many, one }) => ({
  vehicles: many(vehicles),
  leads: many(leads),
  quotes: many(quotes),
  appointments: many(appointments),
  jobs: many(jobs),
  invoices: many(invoices),
  assignedEmployee: one(employees, {
    fields: [customers.assignedEmployeeId],
    references: [employees.id],
  }),
}));

export const vehiclesRelations = relations(vehicles, ({ one }) => ({
  customer: one(customers, { fields: [vehicles.customerId], references: [customers.id] }),
}));

export const leadsRelations = relations(leads, ({ one }) => ({
  customer: one(customers, { fields: [leads.customerId], references: [customers.id] }),
  vehicle: one(vehicles, { fields: [leads.vehicleId], references: [vehicles.id] }),
  stage: one(pipelineStages, { fields: [leads.pipelineStageId], references: [pipelineStages.id] }),
  sourceRel: one(leadSources, { fields: [leads.sourceId], references: [leadSources.id] }),
  assignedEmployee: one(employees, {
    fields: [leads.assignedEmployeeId],
    references: [employees.id],
  }),
}));

export const quotesRelations = relations(quotes, ({ one, many }) => ({
  customer: one(customers, { fields: [quotes.customerId], references: [customers.id] }),
  vehicle: one(vehicles, { fields: [quotes.vehicleId], references: [vehicles.id] }),
  pkg: one(packages, { fields: [quotes.packageId], references: [packages.id] }),
  items: many(quoteItems),
}));

export const quoteItemsRelations = relations(quoteItems, ({ one }) => ({
  quote: one(quotes, { fields: [quoteItems.quoteId], references: [quotes.id] }),
}));

export const jobsRelations = relations(jobs, ({ one, many }) => ({
  customer: one(customers, { fields: [jobs.customerId], references: [customers.id] }),
  vehicle: one(vehicles, { fields: [jobs.vehicleId], references: [vehicles.id] }),
  appointment: one(appointments, { fields: [jobs.appointmentId], references: [appointments.id] }),
  installer: one(employees, { fields: [jobs.installerEmployeeId], references: [employees.id] }),
  checklist: many(jobChecklistItems),
  photos: many(jobPhotos),
}));

export const appointmentsRelations = relations(appointments, ({ one }) => ({
  customer: one(customers, { fields: [appointments.customerId], references: [customers.id] }),
  vehicle: one(vehicles, { fields: [appointments.vehicleId], references: [vehicles.id] }),
  bay: one(bays, { fields: [appointments.bayId], references: [bays.id] }),
  installer: one(employees, {
    fields: [appointments.installerEmployeeId],
    references: [employees.id],
  }),
}));
