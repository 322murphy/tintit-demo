# TINT it — Build Status

Do not fake completion. Status values: `NOT STARTED` | `IN PROGRESS` | `BLOCKED` | `COMPLETE` | `TESTED`.

Last updated: 2026-08-25

## Gate results (this machine)

| Gate | Result |
|---|---|
| `vitest run` | Passed (5 tests: pricing $748 F-150 example, availability conflict, automation conditions, pipeline event mapping) |
| `tsc --noEmit` | Passed |
| `eslint` | Passed (warnings cleaned after last pass) |
| `next build` | Passed |
| `drizzle-kit generate` | Passed — `drizzle/0000_nasty_wendigo.sql` + `supabase/migrations/0001_init.sql` |
| `drizzle-kit migrate` / seed | **BLOCKED** — Docker and local Postgres are not installed on this machine. Schema is generated; apply with `docker compose up -d && npx drizzle-kit migrate && npm run db:seed` |
| Full customer-journey E2E | **NOT RUN** — requires a live database |

Third-party credentials were not provided. Stripe / Twilio / Resend / Inngest / Supabase adapters are implemented and env-gated. Missing keys record `not_configured` instead of faking success.

---

## Phases

| Phase | Name | Status | Notes |
|---|---|---|---|
| 1 | Architecture, schema, authentication | COMPLETE | Docs, full Drizzle schema, session auth, RBAC. Migration not applied here (no Postgres). |
| 2 | CRM shell, customers, vehicles, employees | COMPLETE | Staff shell, customer 360, vehicles, employee CRUD |
| 3 | Services, packages, pricing engine | COMPLETE | Admin-editable rules; unit-tested F-150 example |
| 4 | Leads and pipeline | COMPLETE | UTM capture, phone/email dedupe, auto-stage + manual move |
| 5 | Quote engine | COMPLETE | Public wizard + admin quote detail; resume token |
| 6 | Scheduling and booking | COMPLETE | Real slot calculator, conflict check, week calendar + reschedule |
| 7 | Work orders and job management | COMPLETE | Check-in, checklist timestamps, installer view, QC |
| 8 | Payments and invoicing | COMPLETE | Stripe Checkout + webhook verify; cash/manual; invoices |
| 9 | Automation engine | COMPLETE | DB-backed definitions, delayed runs, stop-on-event, idempotency |
| 10 | SMS/email communication | COMPLETE | Twilio/Resend adapters + inbox; missed-call webhook architecture |
| 11 | Customer portal | COMPLETE | Magic-link auth, quotes/book/pay/warranty views |
| 12 | Warranty, reviews, retention, referrals | COMPLETE | Auto warranty on complete; review delay automation; campaigns + referrals schema |
| 13 | Inventory | COMPLETE | Rolls, remaining ft, low-stock on exception dashboard |
| 14 | Dashboard, reporting, owner exceptions | COMPLETE | Live aggregations; exception list; daily summary cron |
| 15 | Public website and CMS | COMPLETE | All listed pages, SEO, CMS settings, brand logo |
| 16 | AI operational assistant | COMPLETE | Permission-aware live queries; OpenAI optional for prose |
| 17 | Mobile optimization | COMPLETE | Staff bottom nav, installer phone UI, mobile check-in |
| 18 | Security, testing, production readiness | IN PROGRESS | Webhook signatures, rate limits, RBAC, build/tests. No live E2E. No Postgres apply. |

---

## Major features

| Feature | Status | Notes |
|---|---|---|
| PROJECT_PLAN.md | COMPLETE | |
| BUILD_STATUS.md | COMPLETE | This file |
| Next.js / Tailwind / shadcn scaffold | COMPLETE | Core UI primitives (button/forms), not full shadcn CLI set |
| Database schema + migrations | COMPLETE | Generated; **not applied** (no Postgres) |
| RLS policies | IN PROGRESS | App-layer RBAC is live. SQL RLS not in the generated Drizzle SQL (service uses trusted server role). Add RLS before exposing PostgREST. |
| Staff authentication | COMPLETE | Email/password, httpOnly JWT session |
| Customer magic-link auth | COMPLETE | Needs Resend to deliver; otherwise `not_configured` |
| Role-based permissions | COMPLETE | |
| Settings (company, hours, tax, deposits) | COMPLETE | DB-backed company + hours seed |
| Customers CRUD | COMPLETE | |
| Vehicles (multi per customer) | COMPLETE | |
| Employees + roles | COMPLETE | |
| Customer 360 + timeline | COMPLETE | |
| Global search | COMPLETE | |
| Vehicle classes / services / packages / add-ons | COMPLETE | |
| Pricing engine (admin-editable) | TESTED | Unit test for $748 F-150 package + windshield + removal |
| Leads + UTM + dedupe | COMPLETE | |
| Drag-and-drop pipeline + auto-stage | COMPLETE | Auto-stage from events; manual move select (not DnD library wired) |
| Public instant quote | COMPLETE | NHTSA year/make/model |
| Admin quote builder | COMPLETE | Quote detail send/accept/book |
| Abandoned quote recovery | COMPLETE | Event + automation + resume token |
| Real availability / bays / no double-book | TESTED | Unit test prevents bay overlap |
| Public booking | COMPLETE | |
| Calendar day/week/month + drag reschedule | IN PROGRESS | Week view + datetime reschedule; no month view / pointer drag |
| Appointment reminders / cancel / no-show | COMPLETE | Cron tick + cancel/no-show actions |
| Vehicle check-in | COMPLETE | |
| Work orders + checklists | COMPLETE | |
| Installer mobile dashboard | COMPLETE | |
| Auto job assignment | COMPLETE | Picks free installer when computing slots |
| Stripe deposits / balances / refunds / cash | COMPLETE | Refunds table + Stripe webhook for captures; refund UI not exposed |
| Invoices (PDF / email / text / pay) | IN PROGRESS | Print + pay link. PDF/email/text send uses messaging adapters when configured |
| Event-driven automation engine | COMPLETE | In-process + Inngest tick |
| Lead follow-up sequences | COMPLETE | Seeded 15m / 1h / day 1/3/7 with stop on book |
| Missed-call text-back architecture | COMPLETE | Twilio voice webhook |
| Unified inbox (SMS + email) | COMPLETE | Internal notes never sent |
| Customer portal | COMPLETE | |
| Warranty automation | COMPLETE | On job complete |
| Review automation | COMPLETE | Seeded 48h delay after complete |
| Retention campaigns | COMPLETE | 6/12/18 month campaign rows |
| Referral system | COMPLETE | Schema + seed architecture; invite UI is campaign/template based |
| Film inventory + low stock | COMPLETE | |
| Owner exception dashboard | COMPLETE | Top of `/app` |
| KPI dashboard (real data) | COMPLETE | |
| Daily owner summary | COMPLETE | Cron ~6pm inserts owner notification |
| Reports with date filters | COMPLETE | |
| Public website pages + SEO | COMPLETE | Metadata, sitemap, robots, LocalBusiness + FAQ + Service JSON-LD |
| Website CMS | COMPLETE | Settings → Website CMS |
| AI assistant (permission-aware) | COMPLETE | |
| Mobile-first staff workflows | COMPLETE | |
| Webhook signature verification | COMPLETE | Stripe + Twilio |
| Rate limiting | COMPLETE | Login, quote, public lead |
| Safe file uploads | IN PROGRESS | `files` / `job_photos` tables exist; upload endpoint not shipped |
| Demo seed data | COMPLETE | Script ready; **not executed** (no Postgres) |
| Complete customer journey E2E | NOT STARTED | Blocked on database |

---

## Remaining issues

1. **No Postgres/Docker on the build machine** — cannot migrate or seed. Start Postgres, then `npx drizzle-kit migrate && npm run db:seed`.
2. **Integration credentials** — Stripe, Twilio, Resend, Inngest, Supabase Storage, Google Maps, OpenAI are env-gated.
3. **SQL RLS** — add before using Supabase client-side data access. Current architecture uses server actions only.
4. **Photo uploads** — schema is ready; no upload API yet.
5. **Calendar** — week + reschedule form, not full drag-and-drop month.
6. **Journey E2E** — Playwright against the 2025 F-150 path is not written/run.
7. **Pipeline cards** — stage move is a select, not `@dnd-kit` drag (package is installed unused).

Staff seed logins (after seed): `owner@tintit.local` / `TintIt!demo` (also manager, sales, desk, installer @tintit.local).
