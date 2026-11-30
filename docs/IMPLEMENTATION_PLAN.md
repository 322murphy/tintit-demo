# Implementation plan

The spec's 12 phases were executed in dependency order. Foundation work (phases 1–2 and the core services that later phases depend on) was built first and verified with tests; module UIs were then built in parallel by area against the shared services.

| Phase | Scope | Approach in this build |
|---|---|---|
| 1 Architecture & foundation | Repo audit, architecture, schema, config, design system, auth, RBAC, orgs/locations, admin layout, docs, dev env | Fresh repo (previous build archived at git tag `archive/pre-rebuild-2026-11-29`). Drizzle schema (~85 tables) + constraint migration; PGlite embedded DB; session auth; permission catalog + 10 roles; admin shell; design tokens; AGENTS.md. |
| 2 Business configuration | Onboarding, company settings, locations, employees, services, films, vehicle catalog, pricing config | `lib/settings.ts` (validated key/value settings), seed config, settings UI + onboarding wizard. |
| 3 CRM & sales | Customers, leads, pipeline, estimates, approvals, pricing engines | `customers.ts`, `estimates.ts`, `lib/pricing/*` (unit-tested), CRM/pipeline/estimate UIs. |
| 4 Public website | Design, service pages, CMS, quote forms, visualizer, SEO, lead capture | CMS-driven section renderer, dedicated pages, visualizer, structured data, sitemap. |
| 5 Scheduling & payments | Resource calendar, booking engine, holds, deposits, payment processing, notifications | `availability.ts` (tested), `booking.ts` with DB exclusion constraints, Stripe + sandbox, webhook handler, automation notifications. |
| 6 Production operations | Jobs, check-in, installer portal, time, QC, change orders | `jobs.ts` state machine with gates/overrides; installer app. |
| 7 Inventory & purchasing | Rolls, reservations, transactions, suppliers, POs, material costing | `inventory.ts` ledger; purchasing service; planning calculator. |
| 8 Financial operations | Invoices, allocations, refunds, expenses, profitability, exports | `billing.ts`, accounting CSV export with de-dupe. |
| 9 Customer experience | Portal, history, warranties, claims, aftercare, feedback | Token pages, portal, `warranty.ts`. |
| 10 Business growth | Inbox, marketing, automations, reputation, fleet, AI | `messaging.ts`, `automation.ts`, marketing/reputation/fleet/AI modules. |
| 11 Reporting & management | Dashboard, reports, employee/location/marketing reporting | `dashboard.ts`, `reports.ts`. |
| 12 Production preparation | Security/perf/a11y audits, workflow tests, integration verification, docs, deployment | Integration test suite, E2E smoke, docs set, CI, deployment guide. |

## Verification gates after each phase

`npx tsc --noEmit` · `npm run lint` · `npm test` · page smoke checks against the running app · `npm run build` (final).

## Resuming work

See `docs/AI_HANDOVER.md` → "Next actions" and `docs/FEATURE_CHECKLIST.md` for items not yet complete.
