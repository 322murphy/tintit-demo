# TINT it Business Operating System

Production-oriented operating system for a window tint shop: public site, quoting, booking, CRM, jobs, payments, automations, portal.

## Stack

Next.js 15 · TypeScript · Tailwind · PostgreSQL (Drizzle) · Stripe · Twilio · Resend · Inngest

## Local setup

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL` and `SESSION_SECRET`.
2. Start Postgres:

```bash
docker compose up -d
```

3. Migrate and seed:

```bash
npx drizzle-kit migrate
npm run db:seed
```

4. Run the app:

```bash
npm run dev
```

Staff login after seed: `owner@tintit.local` / `TintIt!demo`

## Integrations

Do not fake success. Missing Stripe / Twilio / Resend / Inngest keys record `not_configured` and surface on the owner exception dashboard.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres |
| `SESSION_SECRET` | Staff/customer session JWT |
| `STRIPE_*` | Deposits and balances (webhooks required) |
| `TWILIO_*` | SMS + missed-call webhook |
| `RESEND_API_KEY` / `EMAIL_FROM` | Email |
| `INNGEST_*` | Durable automation runtime |
| `NEXT_PUBLIC_SUPABASE_*` / `SUPABASE_SERVICE_ROLE_KEY` | Auth/storage when using Supabase |
| `OPENAI_API_KEY` | Optional AI assistant prose |

Cron: hit `GET /api/cron/tick` every 5 minutes (Vercel cron or similar) to process delayed automations, reminders, and no-shows.

Twilio missed-call: `POST /api/webhooks/twilio/voice`

Stripe: `POST /api/webhooks/stripe`

See `PROJECT_PLAN.md` and `BUILD_STATUS.md`.
