# AGENTS.md — TINT it Business OS

Read this before changing code. Detailed context: `docs/AI_HANDOVER.md`, `docs/ARCHITECTURE.md`, `docs/FEATURE_CHECKLIST.md`.

## What this is
A window-tint business operating system: public marketing site + instant quote + booking, staff CRM/ERP (`/admin`), installer app (`/installer`), customer portal (`/portal`), dealer/fleet partner portal (`/partner`), and guest token pages (`/e`, `/i`, `/b`, `/w`). One Next.js 15 App Router modular monolith, one Postgres schema.

## Run it
- Node via nvm: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"` (Node 24).
- `npm run dev` → http://localhost:3000. With no `DATABASE_URL`, an embedded PGlite Postgres in `./data/pglite` is migrated and demo-seeded automatically.
- **Only one process may open `./data/pglite` at a time.** Do not run `db:*` scripts or a second dev server while `npm run dev` is running.
- Dev sign-in shortcut (development + DEMO_MODE only): `curl -c /tmp/c.txt "http://localhost:3000/api/dev/session?email=owner@tintit.example"` then `curl -b /tmp/c.txt http://localhost:3000/admin/...`. Customers: `&kind=customer&email=ashley.turner0@example.com`. Partner: `&kind=partner&email=partner@lonestar.example`.
- Demo staff password: `TintIt!demo2026` (see `lib/db/demo-accounts.ts`).
- Checks: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build` (stop the dev server before `build`).

## The repo lives in iCloud Drive
`~/Documents` is iCloud-synced. `node_modules`, `.next`, `data` carry the `com.apple.fileprovider.ignore#P` xattr (`npm run setup:icloud`). iCloud sometimes resurrects old files as `name 2.ext` conflict copies — delete any `* 2.*` files you see.

## Layout
```
app/(site)/…            public website (dark brand theme)
app/(auth)/login        staff sign-in
app/admin/…             staff app (requireStaff + permissions)
app/installer/…         mobile installer app
app/portal/…            customer portal (requireCustomer)
app/partner/…           dealer/fleet portal (requirePartner)
app/e|i|b|w/[token]     guest estimate / invoice / booking / warranty pages (scoped expiring tokens)
app/api/…               webhooks, cron tick, files, public JSON
lib/db/schema.ts        Drizzle schema (single source of truth) → drizzle/ migrations
lib/services/*.ts       business logic (pure functions of db + input). UI never duplicates rules.
lib/pricing, lib/scheduling   pure engines with unit tests
lib/integrations/*      provider adapters (Stripe, Resend, Twilio, AI, NHTSA, storage)
components/ui/*         design system (Button, fields, ActionForm, Dialog, primitives)
```

## Rules
1. **Authorization is server-side.** Pages: `const ctx = await requireStaff("module.action")`. Server actions: `const ctx = await staffAction("module.action")`. Filter every query by `ctx.orgId`; respect locations with `scopedLocationIds(ctx)` / `canAccessLocation`. Hiding buttons (`can(ctx, perm)`) is UX only.
2. **Money is integer cents**, rates are basis points. Use `formatCents`, `zf.money()`. Never use floats for money.
3. **Times are UTC in the DB**; display with `formatInTz(date, tz)` using the location's `timezone` (or `orgTimezone`).
4. **Mutations go through services** in `lib/services/*` (estimates, booking, billing, jobs, inventory, warranty, customers, messaging, automation). Wrap multi-record changes in `db.transaction(async (tx) => …)` and pass `tx` everywhere inside it (PGlite deadlocks if you use `db` inside a transaction).
5. **Server actions** live in `actions.ts` next to the page, use `runAction(zodSchema, formData, fn)` and return `ActionState`. Forms use `<ActionForm action={…}>` + `<SubmitButton>`. Call `revalidatePath` and `kickJobs()` (from `lib/jobs-runner`) after anything that emits events.
6. **Audit** sensitive changes with `audit(db, …)`; customer-visible history with `logActivity`.
7. **No fabricated content.** No fake reviews, certifications, legal limits or film specs. Sample rows carry `is_sample`; film specs show only when `specVerified`. Tint-law guidance needs verified source + effective date before publishing.
8. **Integrations never fake success.** Missing keys → `not_configured`; automations not activated → `test_mode`. The payment sandbox exists only in DEMO_MODE and is labeled.
9. **UI:** use `components/ui/*` and Tailwind tokens (`bg-surface`, `text-muted`, `border-border`, `bg-brand text-brand-ink`, `text-danger`…). Every list needs empty states; every form needs validation errors; keep things keyboard-accessible with visible focus.
10. Don't import constants from `"use client"` files into server components (they become client references). Put shared constants in `lib/`.
11. Keep docs current: update `docs/BUILD_PROGRESS.md`, `docs/FEATURE_CHECKLIST.md`, `docs/KNOWN_ISSUES.md` when you change scope.
