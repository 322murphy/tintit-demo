# Database schema

Source of truth: `lib/db/schema.ts` (Drizzle). Generated SQL: `drizzle/0000_init.sql`; hand-written constraints: `drizzle/0001_constraints.sql`. ~85 tables.

Conventions: UUID primary keys (`gen_random_uuid()`), `org_id` on every tenant table, `location_id` where location-bound, money in integer cents (`*_cents`), percentages in basis points (`*_bps`), `timestamptz` everywhere, `is_sample` flags demo rows.

## Entity groups

**Organization** — `organizations`, `locations` (hours JSON, tax bps, booking rules), `closures`, `roles` (permissions JSON), `users` (staff/customer/partner, `session_version`), `location_memberships`, `employee_profiles` (skills, certifications, working hours, commission rules, hourly cost), `time_off_requests`, `business_settings` (validated key/value), `number_sequences`, `feature_flags`.

**CRM** — `fleet_accounts`, `customers` (type, consent flags, tags, referral code, merge pointer, soft delete), `vehicle_classes`, `vehicle_class_overrides`, `vehicles`, `properties`, `property_windows`, `pipeline_stages`, `leads` (stage, value, probability, UTM, score), `activities` (timeline), `saved_views`.

**Catalog & pricing** — `service_categories`, `services`, `film_manufacturers`, `film_products` (specs JSON + `spec_verified` + source), `coverage_prices` (class × coverage × optional location; unique NULLS NOT DISTINCT), `packages`, `fleet_price_overrides`, `discounts`.

**Sales** — `estimates`, `estimate_versions` (immutable snapshot, `locked_at`), `estimate_options`, `estimate_items`, `estimate_approvals` (signature, IP, user agent, terms snapshot), `access_tokens` (hashed, scoped, expiring, single-use, revocable).

**Scheduling** — `installation_bays`, `appointments` (holds with expiry; **exclusion constraints** on bay and technician time ranges for active statuses), `waitlist_entries`.

**Jobs** — `jobs` (status machine, estimated vs actual labor/material), `job_assignments`, `job_items`, `job_status_history` (with override flag + reason), `change_orders`, `inspection_templates`, `inspections`, `inspection_items`, `time_entries`, `files`.

**Inventory** — `suppliers`, `inventory_items`, `stock_locations`, `film_rolls` (remaining ft ≥ 0), `inventory_transactions` (signed ledger), `material_reservations`, `purchase_orders`, `purchase_order_items`, `receiving_records`.

**Financial** — `invoices` (paid/credited/refunded totals), `invoice_items`, `payments` (unique provider ref + idempotency key), `payment_allocations`, `refunds`, `chargebacks`, `credit_notes`, `checkout_sessions`, `expense_categories`, `expenses`, `commission_records`, `accounting_sync` (unique per provider+entity → no duplicate exports).

**Warranty** — `warranties` (unique per job), `warranty_claims`, `warranty_claim_events`.

**Communications & automation** — `conversations`, `messages` (direction, channel, category, delivery status incl. `not_configured`/`test_mode`/`blocked_consent`), `message_templates`, `consent_records` (append-only consent history), `notifications`, `automations`, `domain_events`, `automation_runs` (unique automation+event), `background_jobs` (unique idempotency key), `integration_configs`, `webhook_events` (unique provider+event id).

**Marketing & CMS** — `campaigns`, `campaign_recipients` (unique campaign+customer), `referrals`, `cms_pages` (published `sections` + `draft_sections`), `blog_posts`, `media_assets`, `faqs`, `testimonials` (status, verified, sample), `gallery_items`, `redirects`, `announcements`, `service_areas`, `tint_law_guidance` (draft until verified).

**Reputation** — `feedback`, `review_invitations`.

**System** — `tasks` (subtasks, recurrence, related entity), `task_comments`, `audit_logs` (before/after JSON, reason, IP), `ai_logs` (intent, tools, tokens, cost), `data_jobs`.

## Integrity rules enforced in the database

- `appointments_no_bay_overlap`, `appointments_no_technician_overlap` (GiST exclusion on `tstzrange(starts_at, ends_at)` for hold/pending_deposit/confirmed/checked_in/in_progress).
- `appointments_time_order` (end > start), `film_rolls_remaining_nonneg`, `inventory_txn_nonzero`, `invoices_paid_nonneg`, `invoices_total_nonneg`, `payments_amount_positive`, `estimate_items_qty_nonneg`.
- Unique: estimate/invoice/job/PO/warranty numbers per org, payment provider refs, idempotency keys, webhook event ids, automation run per event, warranty per job, access-token hash.

## Migrations

- Dev/demo (PGlite): applied automatically at startup (`lib/db/index.ts`).
- Postgres: `npm run db:migrate` (uses `DATABASE_URL`). Then optionally `psql -f supabase/rls.sql`.
- New changes: edit `schema.ts` → `npm run db:generate` → review SQL → commit.

## Retention & deletion

Financial and operational history is preserved (no hard deletes on invoices, payments, jobs, audit logs). Customers are soft-deleted / merged (`deleted_at`, `merged_into_id`). Sample data can be purged in Settings → Sample data. Authorized permanent deletion of a customer's personal data is a documented manual procedure (see `docs/SECURITY.md`).
