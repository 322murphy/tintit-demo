# Integrations

Rule: **missing credentials never fake success.** Adapters return `not_configured`; automations that are not activated record `test_mode`; the payment sandbox only exists in `DEMO_MODE` and is labeled on every screen. Status for each provider is visible in **Admin → Settings → Integrations** (env presence only — secrets are never displayed).

| Integration | Status in this build | Code | Env vars to activate | Activation steps |
|---|---|---|---|---|
| **Stripe** (deposits, invoices, refunds, disputes) | Implemented, not connected | `lib/integrations/payments.ts`, `app/api/webhooks/stripe` | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Create a webhook endpoint `https://<domain>/api/webhooks/stripe` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`. Use test keys in staging. |
| Payment **sandbox** (demo only) | Active when `DEMO_MODE=true` and no Stripe key | `/pay/sandbox/[sessionId]`, `lib/services/payment-events.ts` | — | Automatically disabled when `STRIPE_SECRET_KEY` is set or in production. |
| Stripe Terminal | Not implemented (card-present payments are recorded as "terminal" manual payments) | — | — | Requires supported reader hardware + Terminal location setup. |
| **Resend** (transactional email) | Implemented, not connected | `lib/integrations/email.ts`, `app/api/webhooks/resend` | `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET` | Verify the sending domain (SPF/DKIM) in Resend; add webhook `…/api/webhooks/resend` for delivered/bounced. |
| **Twilio** (SMS) | Implemented, not connected | `lib/integrations/sms.ts`, `app/api/webhooks/twilio/sms`, `…/status` | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Buy a number, complete A2P 10DLC registration, set the Messaging webhook to `…/api/webhooks/twilio/sms` and status callback to `…/status`. STOP/START handled. |
| Twilio Voice / call tracking | Not implemented | — | — | Optional; would log calls into the inbox via a voice webhook. |
| **OpenAI / Anthropic** (assistant phrasing) | Implemented, optional | `lib/integrations/ai.ts` | `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`, optional `AI_PROVIDER`, `AI_MONTHLY_BUDGET_CENTS` | Without a key the assistants answer from deterministic functions only. Models never see raw DB access and never price/book. |
| **NHTSA vPIC** (makes/models, VIN decode) | Live (public API, no key) | `lib/integrations/vehicle-data.ts` | — | Manual vehicle entry always available as fallback. |
| Google Analytics 4 / Tag Manager / Ads / Meta Pixel | Implemented, consent-gated | `components/site/analytics.tsx`, `components/site/track.ts` | Settings → Analytics or `NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_GTM_ID` | Conversion events: phone_click, quote_started, quote_completed, lead_submitted, appointment_started, appointment_confirmed, deposit_paid, purchase_completed. No PII sent. |
| Google Maps | Link-out by default; embed when key set | site location sections | `NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY` | Restrict the key to your domain. |
| Google Search Console | Meta tag from settings | site layout | Settings → Analytics | — |
| **QuickBooks** | Integration-ready (CSV exports + `accounting_sync` de-dupe); API not connected | `lib/services/accounting-export.ts` | `QUICKBOOKS_CLIENT_ID`, `QUICKBOOKS_CLIENT_SECRET` | OAuth app + mapping of income/expense accounts required before live sync. |
| Google / Microsoft Calendar | Not connected (bookings export `.ics`) | `/api/ics/[token]` | — | OAuth per technician would be required. |
| Supabase (Postgres, Storage) | Supported via `DATABASE_URL` and `STORAGE_DRIVER=supabase` | `lib/db`, `lib/integrations/storage.ts` | `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | Create a **private** bucket; apply `supabase/rls.sql`. |
| Manufacturer warranty registration | Not implemented — manual status only | warranties module | — | Never shown as "registered" unless staff record a manual registration reference. |
| Film pattern-cutting software | Not implemented — integration-ready note only | inventory planning | — | No compatibility is claimed. |
| Dealership systems (DMS) | Not implemented — CSV vehicle upload in partner portal | partner portal | — | — |

## Webhook security

- Stripe: `stripe.webhooks.constructEvent` on the raw body; events stored once in `webhook_events` (unique provider + event id); amount must match the checkout session; payments are idempotent on `provider:sessionId`.
- Twilio: `X-Twilio-Signature` HMAC-SHA1 over URL + sorted params (`NEXT_PUBLIC_APP_URL` must match the public URL).
- Resend: Svix signature (`svix-id`, `svix-timestamp`, `svix-signature`) with 5-minute tolerance.
- Sandbox: events HMAC-signed with a key derived from `SESSION_SECRET`; processed by the same handler as Stripe.

## Background processing

`GET/POST /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` runs sweeps (hold expiry, reminders, overdue invoices, estimate expiry), due automation steps and scheduled campaigns. `vercel.json` schedules it every 5 minutes. Long-lived Node servers also run an in-process worker every 60 s (`instrumentation.ts`, disable with `ENABLE_INPROCESS_WORKER=false`).
