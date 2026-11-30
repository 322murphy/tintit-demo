# Master scope — requirement register

Condensed from the original "Master Development Handover" (sections 1–57). Each requirement has a stable ID; status lives in `docs/FEATURE_CHECKLIST.md`.

## Foundation & governance (§1–2, §5, §53–57)
- **GOV-01** Persistent docs set (AGENTS, README, docs/*) maintained during development.
- **GOV-02** Requirement IDs tracked with status; AI handover enables resumption.
- **GOV-03** Modular monolith on Next.js + TS strict + Tailwind + Postgres; adapters for providers.
- **GOV-04** Version control with safe checkpoints; no unauthorized production deploys.
- **GOV-05** Final handover report (§56).

## Business configuration (§4, §6, §50)
- **CFG-01** Configurable service categories/services: enable, disable, rename, categorize, price without code changes.
- **CFG-02** Central business configuration (identity, branding, contacts, hours, tz, currency, tax, social, GBP, service areas, film brands, policies, numbering, notifications).
- **CFG-03** No hardcoded company facts; no invented certifications/history/reviews/affiliations.
- **CFG-04** Onboarding wizard with saved progress and completion status.
- **CFG-05** Development-only sample data separated from production data.

## Roles & permissions (§7)
- **RBAC-01** Default roles: owner, admin, GM, sales, installer, inventory manager, accountant, marketing, customer, partner.
- **RBAC-02** Granular view/create/update/delete/export/approve permissions, editable.
- **RBAC-03** Server-side + database-level enforcement; location restrictions.

## Public website (§8, §39)
- **WEB-01** All required pages (home, about, service pages, film comparison, visualizer, gallery, reviews, pricing, quote, booking, fleet, financing (if available), warranty, FAQ, blog, contact, locations, service areas, portal login, legal pages, accessibility).
- **WEB-02** Homepage sections per spec.
- **WEB-03** Premium automotive visual identity; mobile sticky call/quote actions; accessible contrast.
- **WEB-04** Technical SEO: titles, descriptions, canonical, OG, sitemap, robots, breadcrumbs, structured data (LocalBusiness/Service/Organization/BreadcrumbList), redirects, 404.
- **WEB-05** Analytics (GA4/GTM/Ads/Meta) with consent; meaningful, de-duplicated conversion events without PII.

## CMS (§9)
- **CMS-01** Manage pages/sections/navigation/home/services/films/packages/galleries/blog/FAQs/testimonials/locations/service areas/promotions/announcements/contact/SEO/redirects/media.
- **CMS-02** Draft, preview, publish, unpublish.
- **CMS-03** Media upload with alt text and organization.
- **CMS-04** Never auto-publish fabricated reviews or claims.

## Visualizer (§10)
- **VIS-01** Body style, color, per-window selection, darkness, film comparison, before/after, perspectives, add to quote.
- **VIS-02** Approximation labels; VLT ≠ heat rejection; verified specs only; jurisdiction guidance only when verified.

## Film catalog (§11)
- **FILM-01** Full product attributes incl. specs, rolls, costs, warranty, docs, supplier, SKU/barcode, active.
- **FILM-02** Source documentation for claims; customer comparison; good/better/best.

## Automotive quote engine (§12)
- **AQ-01** Vehicle capture (year/make/model/trim/body/class/VIN/existing tint/notes/photos) with manual fallback.
- **AQ-02** Tint configuration (film, shade, windows, packages, removal, add-ons).
- **AQ-03** Pricing rules (class base, vehicle overrides, film upgrades, packages, labor/material, complexity, removal, minimums, location, dealer/fleet, quantity, promo, tax, deposit, permissioned manual overrides).
- **AQ-04** Server-side integer-cent pricing; snapshots on issued estimates; tamper-proof.
- **AQ-05** Quote output (recommended + alternatives, itemized, duration, deposit, warranty, disclosures, book/save/email).
- **AQ-06** Unsupported/complex vehicles route to manual review.

## Architectural estimating (§13)
- **ARQ-01** Property/building/floor/room/window capture incl. glass type, orientation, access, condition, photos, inspection scheduling.
- **ARQ-02** Calculations: sq ft, materials, waste, material/labor/equipment/travel/removal cost, overhead, margin, minimum, tax.
- **ARQ-03** Multiple film alternatives; line/room/project pricing.
- **ARQ-04** Glass compatibility & thermal-stress human review; proposals with e-approval.

## CRM (§14)
- **CRM-01** Customer types and full 360° profile.
- **CRM-02** Search, filter, sort, paginate, merge (preserving relations), duplicate detection, CSV import/export, bulk actions, custom fields, timeline, saved views.

## Leads & pipeline (§15)
- **LEAD-01** 15 default stages; drag-and-drop Kanban.
- **LEAD-02** Assignment, value, probability, close date, follow-up, scoring, attribution, lost reasons, tasks, notes, sequences, conversion reporting.
- **LEAD-03** Capture from all channels with source/campaign tracking and duplicate prevention.

## Estimates (§16)
- **EST-01** Templates, items, labor, discounts, taxes, deposits, optional upgrades, multi-package, expiry, terms, notes.
- **EST-02** PDF/print, secure online view, e-acceptance + signature, email/SMS delivery, revision history.
- **EST-03** Statuses draft/sent/viewed/accepted/declined/expired/superseded/converted.
- **EST-04** On acceptance: record approval, lock version, update opportunity, deposit request, scheduling, job creation; preserve consent records.

## Booking & scheduling (§17)
- **BOOK-01** Customer booking flow incl. deposit, confirmation, self-service reschedule/cancel per policy.
- **BOOK-02** Resources: locations, bays, installers, skills, hours, buffers, holidays, breaks, time off, maintenance, mobile, travel, multi-day, recurring, waitlist.
- **BOOK-03** Day/week/month/resource/technician calendars, drag-and-drop, status colors, conflict detection, internal booking.
- **BOOK-04** DB/transaction-level double-booking prevention; auto-expiring holds; consistent time zones.

## Check-in (§18)
- **CHK-01** Mobile check-in with vehicle details, damage, tint, glass, belongings, photos, authorization, film/shade confirmation, signature, completion time, tech, bay; portal access to documents.

## Jobs & production (§19)
- **JOB-01** Auto work orders from approved estimates/bookings; 16 statuses.
- **JOB-02** Job record contents (materials, labor, photos, notes, QC, change orders, payment status, warranty).
- **JOB-03** Visual production board; stage timestamps; accountability.
- **JOB-04** Mandatory steps enforced; audited manager overrides.

## Installer portal (§20)
- **INST-01** Mobile-first: assigned jobs, schedule, instructions, timers, materials (barcode), photos, issues, material requests, QC, completion; no financials.

## Quality control (§21)
- **QC-01** Configurable templates (automotive + architectural items).
- **QC-02** Failures create correction tasks; inspector identity/timestamps; resolution or override before completion.

## Inventory (§22)
- **INV-01** Item kinds, storage/business locations, roll records with full attributes, units.
- **INV-02** Receiving, reservations, consumption, waste, damage, returns, transfers, adjustments, counts, reorder thresholds, alerts, valuation, history.
- **INV-03** Transaction ledger; negative-stock prevention; reservation release on cancel; estimated vs actual job material cost.

## Material planning (§23)
- **MAT-01** Dimensions, roll widths, cut estimates, waste, remnants, efficiency, cost; cutting-software integration-ready without false claims.

## Suppliers & POs (§24)
- **PO-01** Supplier profiles, catalogs, pricing, terms, history, lead times, minimums.
- **PO-02** Draft/approval/PDF/email/partial & full receiving/backorders/returns/supplier invoices/inventory updates/cost history.

## Invoicing & payments (§25)
- **PAY-01** Invoice types, partial/progress/final payments, methods, payment links, checkout, credits, refunds, voids, credit notes, receipts.
- **PAY-02** Stripe hosted checkout; Terminal only when configured; no card storage; signed webhooks; idempotent; never paid from redirect; reconciliation.
- **PAY-03** Statuses; refunds/chargebacks tracked separately; branded PDFs; configurable tax.

## Expenses & profitability (§26)
- **FIN-01** Expense tracking with categories, receipts, recurrence, location.
- **FIN-02** Job/service/employee/location profitability; estimated vs actual; not presented as audited statements.
- **FIN-03** Accounting export; QuickBooks-ready; no duplicate sync.

## Customer portal (§27)
- **PORT-01** Profile, vehicles, properties, quotes, estimates (approve/sign), payments, receipts, appointments (reschedule/cancel), job tracking, history, photos, warranties, claims, messages, referrals, feedback.
- **PORT-02** Guest access via scoped expiring tokens; strict per-customer isolation.

## Warranties (§28)
- **WAR-01** Warranty record contents; branded certificates; QR secure links.
- **WAR-02** Claims workflow (8 statuses) with photos, decisions, communication, replacement; no false manufacturer registration.

## Communications (§29)
- **COM-01** Unified inbox (email, SMS, web, notes, calls, portal) with threading, assignment, templates, attachments, delivery status, search, mentions, reminders.
- **COM-02** Provider webhooks; failure/retry tracking; consent & opt-out; transactional vs promotional separation.

## Automation (§30)
- **AUTO-01** Triggers, conditions, delays, actions, templates, active/inactive, history, retries, failure alerts, duplicate prevention, manual testing.
- **AUTO-02** The 10 example automations.
- **AUTO-03** Persistent background jobs; admin activation before live sends.

## Reputation (§31)
- **REP-01** Feedback requests, Google links, invitation history, complaints & resolution, response drafts, testimonial approval; no gating/fake reviews/scraping.

## Marketing (§32)
- **MKT-01** Segmentation, lists, email/SMS campaigns, templates, offers, codes, referral/seasonal/reactivation/fleet/nurture campaigns, scheduling, consent, unsubscribe.
- **MKT-02** Cost, leads, conversions, attribution, delivery stats, clicks, unsubscribes, referral performance; UTM; previews/test sends; approval for bulk.

## AI assistant (§33)
- **AI-01** Internal assistant answering the listed questions.
- **AI-02** Public assistant (FAQ, films, services, packages, lead capture, routing to quote/booking, escalation).
- **AI-03** Safeguards: permissions, restricted functions, PII protection, untrusted input, no SQL/shell, approvals, logs, usage tracking, rate & spend limits, disable switch.

## Dealer & fleet (§34)
- **B2B-01** Accounts, contacts, negotiated/contract pricing, POs, vehicles, bulk bookings, recurring needs, consolidated invoices, statements, terms, credit limits, balances, reporting.
- **B2B-02** Partner portal (requests, vehicle uploads, status, scheduling, estimates, invoices, statements, history) with account isolation.

## Employees (§35)
- **EMP-01** Profiles, roles, permissions, locations, skills, certifications, hours, availability, time off, time tracking, jobs, productivity, commissions, performance.
- **EMP-02** Compensation calculations for reporting; payroll-prep export (no payroll tax).

## Tasks (§36)
- **TASK-01** Tasks/subtasks, priorities, due dates, assignees, departments, statuses, comments, attachments, recurrence, reminders; linked to entities; personal & team views.

## Dashboard (§37)
- **DASH-01** Primary metrics list.
- **DASH-02** Widgets list; filters (date, location, service, employee); documented calculations from real records.

## Reporting (§38)
- **RPT-01** 24 reports with CSV/PDF export, definitions, saved configurations, scheduled delivery after setup.

## Multi-location (§40)
- **LOC-01** Per-location address/contact/hours/tz/employees/bays/inventory/services/pricing/booking/tax/reporting/content.
- **LOC-02** Combined or per-location views; employee location restrictions; schema ready for multiple orgs.

## Settings (§41)
- **SET-01** All listed settings sections; validated and audited; sensitive changes privileged.

## Admin navigation (§42)
- **NAV-01** Sidebar + mobile nav with all sections; global search, quick-create, notifications, location switcher, profile, dark/light, collapsible, breadcrumbs; role-based visibility.

## Database (§43)
- **DB-01** Normalized schema covering all entity groups with FKs, indexes, uniques, checks.
- **DB-02** Transactions for critical operations; soft deletion with retention; reproducible migrations and seed.

## API/backend (§44)
- **API-01** Validated operations per domain; auth; org/location scoping; consistent responses; pagination/filter/search; rate limits; structured errors; idempotency; tracing; logging; documentation; business logic in services.

## Security (§45)
- **SEC-01** Auth, recovery, optional MFA, RBAC, RLS, isolation, sessions, validation, encoding, injection/XSS/CSRF protection, rate limits, headers/CSP, webhook verification, secure uploads, private storage, signed URLs, secrets, redaction, audit, backups.
- **SEC-02** Data export/deletion workflows; retention; legal content human-reviewed.

## Accessibility & responsiveness (§46)
- **A11Y-01** Devices list; mobile-first public/portal; touch-optimized installer.
- **A11Y-02** Keyboard, labels, focus, contrast, screen readers, dialogs, validation, reduced motion, loading/empty/error states, confirmations, success notices; WCAG 2.2 AA verification documented.

## Performance (§47)
- **PERF-01** Image optimization, lazy loading, SSR, efficient indexed queries, pagination, safe caching, code splitting, background processing, efficient reports; Core Web Vitals; no private data in shared caches.

## PWA (§48)
- **PWA-01** Manifest, icons, installable admin/installer, network status, safe draft recovery; no insecure offline caching.

## Integrations (§49)
- **INT-01** Stripe, email, SMS, accounting, analytics, maps, calendar, AI, vehicle data, optional manufacturer/cutting/DMS/reputation; status screens; no simulated success in production.

## End-to-end workflows (§51)
- **WF-A** Automotive customer (22 steps). **WF-B** Residential (14). **WF-C** Commercial (15). **WF-D** Dealer/fleet (8). **WF-E** Warranty claim (9).

## Testing (§52)
- **TEST-01** Unit, integration, permission, E2E, webhook, concurrency, pricing, inventory, automation, accessibility, responsive tests with the listed scenarios; documented results.

## Deployment (§54)
- **DEP-01** Environments; env example; migrations; setup; deploy config; CI/CD; monitoring; health checks; backup/recovery/rollback; admin setup; domain; integration activation.
