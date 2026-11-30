# API documentation

The app is a modular monolith: most reads are **server components** and most writes are **server actions** (POSTs with built-in same-origin protection) that call the service layer. HTTP route handlers exist only where an external caller needs them (webhooks, cron, files, public JSON, exports).

## Conventions

- **Auth**: staff/customer/partner session cookie `tintit_session` (httpOnly JWT). Guest documents use scoped tokens in the URL (`/e/<token>` etc.).
- **Errors**: route handlers return JSON `{ error }` with 4xx/5xx; server actions return `ActionState { ok, error?, fieldErrors?, message?, data? }`.
- **Idempotency**: payments (`idempotency_key`, `provider+provider_ref`), webhooks (`provider+event_id`), automation runs (`automation+event`), background jobs (`idempotency_key`), accounting exports (`provider+entity`).
- **Tracing**: every response carries `x-request-id`.
- **Rate limits**: see `docs/SECURITY.md`.

## HTTP endpoints

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | none | Liveness/readiness, DB latency, configured integrations (booleans). |
| `GET\|POST /api/cron/tick` | `Authorization: Bearer $CRON_SECRET` | Sweeps (holds, reminders, overdue, estimate expiry), due automation steps, scheduled campaigns. Returns counts. |
| `POST /api/webhooks/stripe` | Stripe signature | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`. |
| `POST /api/webhooks/twilio/sms` | Twilio signature | Inbound SMS → inbox; STOP/START consent. Returns TwiML. |
| `POST /api/webhooks/twilio/status` | Twilio signature | Delivery status → `messages.status`. |
| `POST /api/webhooks/resend` | Svix signature | Delivered/bounced → `messages.status`. |
| `GET /api/files/:id` | session + ownership | Streams a private upload (staff by module permission; customers only their customer-visible files). |
| `GET /api/media/:id` | none | Public CMS image. |
| `GET /api/public/vehicles/models?make=&year=` | none (rate-limited) | NHTSA model list for the quote wizard. |
| `GET /api/public/vin/:vin` | none (rate-limited) | VIN decode. |
| `POST /api/public/assistant` | none (rate-limited) | Website assistant: deterministic answers + lead capture. |
| `GET /api/ics/:token` | booking token | Calendar file for an appointment. |
| `GET /admin/customers/export` | `customers.export` | Customers CSV (audited). |
| `GET /admin/reports/:key/export` | `reports.export` | Report CSV. |
| `GET /api/dev/session?email=&kind=` | **development + DEMO_MODE only** | Test sign-in shortcut; 404 otherwise. |

## Service layer (selected functions)

All services take `db` (or a transaction `tx`) as the first argument and are org-scoped.

| Module | Functions |
|---|---|
| `customers.ts` | `findDuplicate`, `findOrCreateCustomer`, `captureLead`, `scoreLead`, `mergeCustomers` |
| `catalog.ts` | `loadAutoCatalog`, `listFilms`, `listPackages`, `listServices`, `listAddons`, `resolveVehicleClass`, `findDiscount` |
| `estimates.ts` | `createAutomotiveEstimate`, `createArchitecturalEstimate`, `createManualEstimate`, `reviseEstimate`, `sendEstimate`, `markEstimateViewed`, `acceptEstimate`, `declineEstimate`, `getEstimateFull`, `estimateLink` |
| `booking.ts` | `getAvailability`, `availableDates`, `createAppointment`, `confirmAfterDeposit`, `cancelAppointment`, `rescheduleAppointment` |
| `jobs.ts` | `transitionJob`, `recordCheckIn`, `startQc`, `completeQc`, `overrideQc`, `startTimer`, `stopTimer`, `addChangeOrder`, `decideChangeOrder` |
| `inventory.ts` | `onHand`, `postTransaction`, `consumeForJob`, `reserveForJob`, `releaseReservations`, `adjustStock`, `transferStock`, `stockSummary`, `itemLedger` |
| `billing.ts` | `createInvoice`, `createFinalInvoiceForJob`, `createConsolidatedInvoice`, `startCheckout`, `applyVerifiedPayment`, `refundPayment`, `voidInvoice`, `issueCreditNote`, `invoiceWithItems` |
| `payment-events.ts` | `processCheckoutCompleted` (shared by Stripe and sandbox) |
| `warranty.ts` | `issueWarrantyForJob`, `submitClaim`, `updateClaim`, `createReplacementJob`, `claimTimeline` |
| `messaging.ts` | `sendToCustomer`, `sendTemplate`, `recordInbound`, `setConsent`, `consentAllows`, `renderTemplate` |
| `automation.ts` | `emitEvent`, `processDueJobs`, `runSweeps`, `buildVars`, `evaluateConditions`, `recentRuns` |
| `files.ts` | `saveUpload`, `filesFor`, `saveMedia` |
| Pure engines | `priceAutomotive`, `computeDeposit` (`lib/pricing/automotive.ts`); `priceArchitectural` (`lib/pricing/architectural.ts`); `computeSlots` (`lib/scheduling/availability.ts`) |

## Domain events

`lead.created`, `quote.completed`, `estimate.sent|viewed|accepted|declined`, `appointment.booked|confirmed|upcoming|cancelled`, `deposit.paid`, `payment.received`, `invoice.paid|overdue`, `customer.checked_in`, `job.status_changed|completed|delivered`, `inventory.low_stock`, `warranty.issued`, `warranty_claim.submitted`, `feedback.received`. Automations subscribe by `trigger_event`; `cancel_on` lists events that stop a running sequence for the same customer.
