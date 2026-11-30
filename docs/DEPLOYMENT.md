# Deployment & operations

## Environments

| Env | Database | Payments | Messaging | Notes |
|---|---|---|---|---|
| Local development | Embedded PGlite (`./data/pglite`), auto-seeded | Sandbox | Logged (`not_configured`) | `DEMO_MODE=true` |
| Testing / CI | PGlite in memory (`memory://`) | Sandbox | Logged | `npm test` |
| Staging | Hosted Postgres (separate project) | Stripe **test** keys | Resend/Twilio test credentials or sandbox numbers | `DEMO_MODE=false`, seed optional |
| Production | Hosted Postgres with PITR backups | Stripe live | Live | `DEMO_MODE=false`; never seed demo data |

Never use production credentials outside production. Never run tests against production data.

## Local setup

```bash
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"   # Node 20.11+ (24 recommended)
npm install
npm run setup:icloud        # only if the repo lives in iCloud Drive
cp .env.example .env.local  # set SESSION_SECRET (48+ random chars)
npm run dev                 # http://localhost:3000 — migrates + seeds PGlite
```

Reset the demo database: stop the dev server, `npm run db:reset`.

## Production (Vercel + Supabase/Neon example)

1. Create a Postgres database (Supabase/Neon/RDS) with point-in-time recovery.
2. Set environment variables (see `.env.example`): `DATABASE_URL` (pooled, `sslmode=require`), `SESSION_SECRET`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET`, `DEMO_MODE=false`, storage (`STORAGE_DRIVER=supabase` + bucket), and any provider keys you are activating.
3. Apply migrations from CI or your machine: `DATABASE_URL=… npm run db:migrate`, then `psql "$DATABASE_URL" -f supabase/rls.sql` (Supabase).
4. Create the real organization and owner (no demo data): `DATABASE_URL=… npm run bootstrap:org -- --name "Your Tint Co" --owner you@yourdomain.com --owner-name "Your Name" --tz America/Chicago`. It prints a one-time temporary password. Sign in, change it (Profile), then finish **Admin → Onboarding** (hours, prices, films, policies, integrations).
5. Deploy (`vercel --prod` after review). `vercel.json` schedules `/api/cron/tick` every 5 minutes; Vercel sends `Authorization: Bearer $CRON_SECRET`.
6. Configure webhooks (Stripe, Twilio, Resend) — see `docs/INTEGRATIONS.md`.
7. Domain: add the domain in Vercel, set DNS (A/CNAME), update `NEXT_PUBLIC_APP_URL`, Stripe/Twilio/Resend webhook URLs.
8. Smoke test: `/api/health`, sign in, create a test estimate, run a Stripe test payment, confirm webhook processed.

> PGlite is for development/demo on a single long-lived Node process. Serverless platforms need `DATABASE_URL`.

## Self-hosted Node

`npm ci && npm run build && npm start` behind a reverse proxy (TLS). The in-process worker (`instrumentation.ts`) runs only if `ENABLE_INPROCESS_WORKER=true` in production; otherwise schedule `curl -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/tick` every 1–5 minutes.

## CI/CD

`.github/workflows/ci.yml`: install → typecheck → lint → unit/integration tests → build. Deploy previews per PR (Vercel). Production deploys only from `main` after review — **no automatic production deploys without authorization.**

## Monitoring

- Health: `GET /api/health` (DB latency, driver, which integrations are configured).
- Errors: add Sentry (`@sentry/nextjs`) or your provider; every response carries `x-request-id` for correlation.
- Automation failures notify owners/admins in-app; background queue status in Admin → Automations.
- Webhook processing status: Admin → Payments → Reconciliation.

## Backups & recovery

- Enable PITR on the hosted database; take a logical dump before every migration (`pg_dump -Fc`).
- Quarterly restore drill into a staging database; verify `npm run db:migrate` + app boot + `/api/health`.
- Uploaded files: private bucket with versioning/lifecycle rules.

## Rollback

1. Re-deploy the previous Vercel deployment (instant).
2. Migrations are additive by convention; if a migration must be reverted, restore from the pre-migration dump into a new database and repoint `DATABASE_URL`.
3. Disable a misbehaving automation instantly in Admin → Automations (toggle off / live off).
