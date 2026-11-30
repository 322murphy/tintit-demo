# TINT it — Business Operating System

A complete operating system for a professional window-tint business: premium public website with instant quotes, a shade visualizer and online booking; a staff CRM/ERP (leads, estimates, scheduling, production, inventory, purchasing, invoicing, warranties, marketing, automations, reporting, AI assistant); a mobile installer app; a customer portal; and a dealer/fleet partner portal — all on one database.

> **This repository currently runs as a client demo** (`DEMO_MODE=true`): all customers, prices, reviews and business details are sample data, and online payments use a clearly labeled no-charge sandbox. See `docs/DEPLOYMENT.md` to run it for real.

## Quick start

```bash
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"    # Node 20.11+ (24 recommended)
npm install
npm run setup:icloud      # only if the repo is inside iCloud Drive (~/Documents)
cp .env.example .env.local   # then set SESSION_SECRET to 48+ random characters
npm run dev               # → http://localhost:3000
```

On first start the embedded Postgres (PGlite, `./data/pglite`) is migrated and filled with demo data (~10 s).

| Where | URL | Sign in |
|---|---|---|
| Public website | `/` | — |
| Instant quote → estimate → book → pay | `/quote` | — |
| Staff app | `/admin` | `/login` — demo buttons for every role, password `TintIt!demo2026` |
| Installer app | `/installer` | `installer@tintit.example` |
| Customer portal | `/portal` | `/portal/login` with `ashley.turner0@example.com` (demo shows the magic link on screen) |
| Dealer/fleet portal | `/partner` | `partner@lonestar.example` / `TintIt!demo2026` |
| Health | `/api/health` | — |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (auto-migrates + seeds PGlite) |
| `npm run build && npm start` | Production build / server |
| `npm test` | Unit + integration tests (in-memory Postgres) |
| `npm run test:e2e` | Playwright smoke tests against a running server |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm run db:reset` | Recreate the demo database (stop the dev server first) |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |
| `npm run db:generate` | Generate a migration after editing `lib/db/schema.ts` |
| `npm run bootstrap:org` | Create a real (non-demo) organization + owner |
| `npm run db:stats` | Row counts / distributions |

## Stack

Next.js 15 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS v4 · Drizzle ORM · PostgreSQL (PGlite locally, Supabase/Neon/RDS in production) · Zod · Recharts · dnd-kit · Stripe · Resend · Twilio · optional OpenAI/Anthropic · NHTSA vPIC · Vitest · Playwright.

## Documentation

`AGENTS.md` (start here for contributors/AI agents) · `docs/ARCHITECTURE.md` · `docs/DATABASE_SCHEMA.md` · `docs/MASTER_SCOPE.md` · `docs/FEATURE_CHECKLIST.md` · `docs/BUILD_PROGRESS.md` · `docs/API_DOCUMENTATION.md` · `docs/INTEGRATIONS.md` · `docs/SECURITY.md` · `docs/DEPLOYMENT.md` · `docs/TEST_RESULTS.md` · `docs/KNOWN_ISSUES.md` · `docs/CHANGELOG.md` · `docs/AI_HANDOVER.md` · `docs/FINAL_REPORT.md`.

## Honesty rules baked in

No fabricated reviews, certifications, statistics, film specifications or tint laws. Unverified film specs never display publicly; tint-law guidance can't be published without a source and effective date; legal pages are marked as drafts until reviewed; integrations without credentials report `not_configured` instead of pretending to send or charge.
