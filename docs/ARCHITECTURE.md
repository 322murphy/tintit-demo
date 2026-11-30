# Architecture

## Overview

TINT it Business OS is a **modular monolith**: one Next.js 15 (App Router) application, one PostgreSQL schema, and a service layer that every surface shares. No microservices; external providers sit behind small adapters so they can be swapped.

```
                ┌────────────────────────── Next.js (Node runtime) ──────────────────────────┐
 Browser ──────▶│ app/(site)      public website, quote, booking (dark brand theme)          │
                │ app/e|i|b|w     guest documents via scoped, expiring tokens                 │
                │ app/portal      customer portal          app/partner   dealer/fleet portal  │
                │ app/admin       staff CRM/ERP            app/installer mobile shop-floor    │
                │ app/api         webhooks · cron tick · files · public JSON · health         │
                │        │ server components / server actions / route handlers               │
                │        ▼                                                                    │
                │ lib/services/*  business logic (estimates, booking, billing, jobs, …)       │
                │ lib/pricing, lib/scheduling   pure engines (unit-tested)                    │
                │ lib/integrations/*   Stripe · Resend · Twilio · AI · NHTSA · storage        │
                │        ▼                                                                    │
                │ lib/db (Drizzle) ── PGlite (embedded, dev/demo)  or  Postgres (DATABASE_URL)│
                └─────────────────────────────────────────────────────────────────────────────┘
```

## Key decisions (and why)

| Decision | Rationale |
|---|---|
| Next.js 15 App Router, React 19, TypeScript strict | Server components keep data access on the server; server actions give CSRF-protected mutations without an API layer per form. |
| Drizzle ORM + SQL migrations in `drizzle/` | Typed queries, reviewable SQL, works with both drivers. |
| **PGlite** (Postgres in WASM) for local/demo | Real Postgres semantics (exclusion constraints, `btree_gist`, transactions) with zero install. `DATABASE_URL` switches to hosted Postgres/Supabase. |
| Custom session auth (JWT in httpOnly cookie, bcrypt) | Works offline for demos; stateless sessions with a `session_version` for instant revocation. Supabase Auth can replace it later without touching services. |
| Server Actions + Zod (`runAction`) instead of React Hook Form | Progressive enhancement (forms work without JS), one validation path, fewer client bundles. |
| Server-side pagination/filter tables instead of TanStack Table | Scales to large datasets and keeps queries on the server; URL-driven filters are shareable/bookmarkable. |
| Event log + DB-backed job queue (`domain_events`, `automation_runs`, `background_jobs`) | Persistent, retryable, idempotent automations — no browser timers. Triggered by `/api/cron/tick`, `after()` and an in-process dev worker. |
| Integer cents, basis points | No floating-point money errors. |
| Pricing snapshots on estimate versions | Catalog changes never alter issued/accepted estimates. |
| Exclusion constraints on appointments | Double booking is impossible at the database level, not just in the UI. |

## Request flow

1. `middleware.ts` (edge) does a cheap cookie gate for `/admin` and `/installer`, adds `x-request-id` and `x-pathname`.
2. Pages call `requireStaff(perm)` / `requireCustomer()` / `requirePartner()` (verify JWT → load user, role permissions, location memberships).
3. Queries always filter by `ctx.orgId`; location-bound data uses `scopedLocationIds(ctx)`.
4. Mutations: `actions.ts` → `runAction(zod, formData, fn)` → `staffAction(perm)` → service (inside `db.transaction` when multi-record) → `audit()` / `logActivity()` → `emitEvent()` → `revalidatePath()` + `kickJobs()`.

## Modules (service files)

| Domain | Service | Notes |
|---|---|---|
| Customers & leads | `customers.ts`, `leads.ts` | Duplicate detection (phone/email), lead de-dupe window, merge re-points every FK. |
| Catalog | `catalog.ts` | Location → org price fallback, fleet overrides, discount codes. |
| Pricing | `lib/pricing/automotive.ts`, `architectural.ts` | Pure, deterministic, tested. |
| Estimates | `estimates.ts` | Options (good/better/best), versions, approvals with signature, locking, deposit invoice + job on acceptance. |
| Scheduling | `lib/scheduling/availability.ts`, `booking.ts` | Slots from hours, bays, techs, skills, closures, time off, buffers; holds expire. |
| Jobs | `jobs.ts` | State machine with gates (check-in signature, passed QC), audited overrides, time tracking, change orders. |
| Inventory | `inventory.ts` | Transaction ledger, roll-level tracking, reservations, negative-stock prevention, low-stock events. |
| Billing | `billing.ts`, `payment-events.ts` | Invoices, allocations, credits, refunds, void; single idempotent path for verified payments. |
| Warranty | `warranty.ts` | Auto-issued on completion; claims workflow; replacement jobs. |
| Messaging | `messaging.ts` | Consent enforcement, templates, conversation threading, honest delivery status. |
| Automation | `automation.ts` | Triggers, conditions, delayed steps, stop-on events, retries, sweeps. |

## Multi-location & multi-org

Every tenant table carries `org_id`; location-bound tables carry `location_id`. Roles can be all-location or restricted via `location_memberships`. The public site serves the first org (or `ORG_SLUG`); adding domain → org mapping later does not require a schema change.

## Time

All timestamps are `timestamptz` (UTC). Business rules (hours, slots, reminders, reports) run in the location's IANA time zone using `lib/dates.ts` (Intl-based, DST-safe, unit-tested).
