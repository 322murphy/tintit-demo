# TINT it Business Operating System — Project Plan

This document is the architecture source of truth for the Window Tint Business Operating System. Humans handle installation, important conversations, quality control, and exceptions. Software handles everything predictable.

**Brand:** TINT it  
**Primary aesthetic:** Dark automotive, saturated yellow (`#F5C400`), black, chrome/silver accents.

---

## 1. Architecture

### 1.1 Stack

| Layer | Choice |
|---|---|
| App | Next.js 15 App Router, TypeScript (strict) |
| UI | Tailwind CSS, shadcn/ui |
| Database | PostgreSQL (Supabase locally and in production) |
| ORM | Drizzle ORM |
| Auth | Supabase Auth — staff email/password; customer magic-link |
| Storage | Supabase Storage (photos, invoices, files) |
| Automations | Inngest (events, delays, cron, retries, idempotency) |
| Payments | Stripe (Checkout / PaymentIntents + verified webhooks) |
| SMS | Twilio |
| Email | Resend |
| Vehicles | NHTSA vPIC (year / make / model) |
| Maps | Google Places (optional, env-gated) |
| AI | Optional OpenAI/Anthropic tools; never silent financial/destructive actions |

Missing third-party credentials **do not fake success**. Adapters record `not_configured`, skip the send, and surface on the owner exception dashboard.

### 1.2 Application layout

```
app/
  (public)/            Marketing site, quote, booking
  (portal)/portal/     Customer magic-link area
  (staff)/app/         CRM (dashboard, pipeline, customers, schedule, jobs, inbox, inventory, reports, settings)
  (staff)/installer/   Simplified mobile installer UI
  api/                 Webhooks (stripe, twilio, resend, inngest)
```

Staff roles: `OWNER | MANAGER | SALES | FRONT_DESK | INSTALLER`  
Customer role: `CUSTOMER` (portal only)

Middleware + server-side permission checks enforce RBAC. Service-role keys never ship to the browser.

### 1.3 Core customer lifecycle

```
VISITOR → QUOTE STARTED → LEAD CREATED → AUTOMATIC FOLLOW-UP
  → QUOTE GENERATED → QUOTE ACCEPTED → APPOINTMENT BOOKED → DEPOSIT PAID
  → REMINDERS → ARRIVAL → CHECK-IN → JOB CREATED → INSTALLER ASSIGNED
  → INSTALLATION → QC → READY FOR PICKUP → CUSTOMER NOTIFIED
  → BALANCE PAID → JOB COMPLETED → INVOICE → WARRANTY
  → REVIEW REQUEST → RETENTION / REACTIVATION
```

Customer + vehicle + service data flows forward automatically. Employees never re-enter known information.

---

## 2. Database design

UUID primary keys. Foreign keys. Indexes on phone, email, VIN, plate, quote/job/invoice numbers. `created_at` / `updated_at` on all tables. Audit via `activity_logs`.

### Identity
- `profiles` — 1:1 with `auth.users`; role, name, phone
- `employees` — skills, bay preference, hire date, active flag
- `permissions` / `role_permissions` — RBAC matrix

### CRM
- `customers`, `vehicles`, `leads`, `lead_sources`
- `pipeline_stages` (admin-reorderable)
- `tags`, `customer_tags`, `notes`, `tasks`, `activity_logs`

### Catalog & quoting
- `vehicle_classes`, `services`, `packages`, `addons`
- `pricing_rules` (class + package + coverage + addon)
- `quotes`, `quote_items`

### Scheduling
- `locations`, `bays`, `business_hours`, `holidays`
- `appointments` (bay + installer + duration; prevent overlap)

### Jobs
- `jobs`, `job_checklist_items`, `job_checklist_events`, `job_photos`

### Money
- `invoices`, `invoice_items`, `payments`, `refunds`

### Comms & automation
- `conversations`, `messages`, `templates`
- `automations`, `automation_runs`, `automation_events`

### Ops
- `inventory_items`, `inventory_transactions`
- `warranties`, `referrals`, `reviews`, `campaigns`
- `files`, `notifications`, `settings`, `cms_pages`, `cms_blocks`

Row Level Security: staff authenticated users can operate on tenant data; customers can only see their own records; service role used only in trusted server actions / Inngest.

---

## 3. Integrations

| Integration | Purpose | Required env |
|---|---|---|
| Supabase | Auth, Postgres, Storage | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` |
| Stripe | Deposits, balances, refunds | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` |
| Twilio | SMS, missed-call webhook | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` |
| Resend | Transactional email | `RESEND_API_KEY`, `EMAIL_FROM` |
| Inngest | Automation runtime | `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY` |
| Google Places | Address autocomplete | `GOOGLE_MAPS_API_KEY` (optional) |
| OpenAI / Anthropic | AI assistant | `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` (optional) |
| App | Public URL | `NEXT_PUBLIC_APP_URL` |

Adapters live in `lib/integrations/`. Webhooks verify signatures. Local development: `supabase start` + Inngest dev server.

---

## 4. Automation architecture

Inngest functions subscribe to domain events:

`lead.created`, `quote.started`, `quote.abandoned`, `quote.generated`, `quote.viewed`, `quote.accepted`, `appointment.booked`, `appointment.approaching`, `appointment.cancelled`, `appointment.missed`, `deposit.paid`, `customer.checked_in`, `job.started`, `job.status_changed`, `job.ready`, `job.completed`, `invoice.created`, `payment.received`, `balance.overdue`, `review.received`, `lead.inactive`, `customer.inactive`

Each run:

1. Loads enabled automation definitions from DB
2. Evaluates conditions
3. Dispatches actions via `ActionDispatcher`
4. Writes `automation_runs` (status, attempts, error)
5. Uses idempotency keys
6. Stops when the objective is completed (e.g. booked → stop lead follow-up)

Failures never disappear: they retry, then surface on the owner exception dashboard.

---

## 5. Development phases

| Phase | Scope |
|---|---|
| 1 | Architecture, plan, schema, auth |
| 2 | CRM shell, customers, vehicles, employees |
| 3 | Services, packages, pricing engine |
| 4 | Leads and pipeline |
| 5 | Quote engine |
| 6 | Scheduling and booking |
| 7 | Work orders and jobs |
| 8 | Payments and invoicing |
| 9 | Automation engine |
| 10 | SMS/email communication |
| 11 | Customer portal |
| 12 | Warranty, reviews, retention, referrals |
| 13 | Inventory |
| 14 | Dashboard, reporting, exceptions |
| 15 | Public website and CMS |
| 16 | AI operational assistant |
| 17 | Mobile optimization |
| 18 | Security, testing, production readiness |

After every phase: update `BUILD_STATUS.md`, typecheck, lint, production build, migrate, test affected workflows, document remaining issues.

---

## 6. Testing strategy

- **Unit:** pricing engine, availability calculator, pipeline auto-move, automation conditions, idempotency
- **Integration:** quote → lead, booking → appointment, Stripe webhook → payment, job ready → message enqueue
- **E2E (Phase 18):** 2025 Ford F-150 → Premium Ceramic → quote → lead → book → deposit → check-in → job → QC → ready → balance → invoice → warranty → review delay
- **Demo seed:** John Smith / 2025 F-150 / Premium Ceramic; Sarah Martinez / 2024 Tesla Model Y plus related records

---

## 7. Implementation checklist

- [ ] Phase 1 — schema + auth
- [ ] Phase 2 — customers / vehicles / employees
- [ ] Phase 3 — pricing catalog
- [ ] Phase 4 — leads / pipeline
- [ ] Phase 5 — quotes
- [ ] Phase 6 — scheduling
- [ ] Phase 7 — jobs / check-in
- [ ] Phase 8 — payments / invoices
- [ ] Phase 9 — automations
- [ ] Phase 10 — communications
- [ ] Phase 11 — portal
- [ ] Phase 12 — warranty / reviews / retention
- [ ] Phase 13 — inventory
- [ ] Phase 14 — dashboards / reports
- [ ] Phase 15 — public site / CMS
- [ ] Phase 16 — AI assistant
- [ ] Phase 17 — mobile
- [ ] Phase 18 — security / E2E / production gates

See `BUILD_STATUS.md` for live status of each feature.
