# Security & privacy

## Controls in place

| Area | Implementation |
|---|---|
| Authentication | Staff: email + password (bcrypt cost 10–12), rate-limited (8 attempts / 15 min per IP+email), constant-time compare for unknown emails. Customers: single-use magic links (30 min). Partners: password. |
| Sessions | HS256 JWT in an httpOnly, SameSite=Lax, Secure (prod) cookie; 12 h staff / 14 d customer; `session_version` enables "sign out everywhere" and password-reset revocation. |
| Authorization | Role permissions (`module.action`) checked server-side in every page (`requireStaff`) and action (`staffAction`); location restrictions via memberships; customers/partners can only reach their own records (`ctx.customerId` / `ctx.fleetAccountId` filters). Hidden buttons are UX only. |
| Guest links | `access_tokens`: random 192-bit tokens, only SHA-256 hashes stored, scoped (estimate/invoice/booking/warranty/portal_login/…), expiring, revocable, single-use where appropriate. |
| Input validation | Zod on every action/route; integer-cent money parsing; UUID checks; length limits. |
| Output encoding | React escaping; CMS rich text rendered via a safe markdown subset (no raw HTML injection); emails HTML-escaped. |
| SQL injection | Drizzle parameterized queries only; no string-built SQL from user input. |
| CSRF | Next.js Server Actions enforce same-origin; webhooks are signature-verified; no state-changing GETs (except signed cron). |
| Headers | CSP, X-Frame-Options DENY, frame-ancestors 'none', nosniff, Referrer-Policy, Permissions-Policy, HSTS (prod) — `next.config.ts`. |
| Rate limiting | Login, quote, contact, assistant, portal login, public vehicle APIs (`lib/rate-limit.ts`, in-memory; use Redis/Upstash for multi-instance). |
| Files | Magic-byte type sniffing, 10 MB limit, allow-list (JPG/PNG/WEBP/HEIC/PDF), random object keys, private storage, streamed only after authorization (`/api/files/[id]`). CMS media is a separate public bucket path. |
| Payments | Hosted Stripe Checkout (no card data touches the app), signed webhooks, idempotent processing, amount verification, never marked paid from a redirect. |
| Secrets | Env vars only; `.env*` git-ignored; health/integration pages show presence booleans only; service-role keys never reach the browser. |
| Audit | `audit_logs` for sign-ins, overrides, price revisions, refunds, voids, settings and permission changes, exports, merges, stock adjustments. |
| AI | Deterministic, permission-checked functions only; models phrase facts and never get DB/SQL/shell access; prompts treated as untrusted; usage logged with budget limit; can be disabled. |
| Messaging consent | Consent history table; STOP/START honored; marketing requires opt-in; transactional vs marketing separated; test mode until automations are activated. |
| Database | Exclusion constraints, check constraints, unique keys for idempotency; Supabase RLS deny-all for anon/authenticated (`supabase/rls.sql`). |

## Known gaps / production to-dos

- Optional MFA (TOTP) for staff is not yet implemented — recommended for owner/admin/accountant accounts.
- Password reset by email exists for customers via magic links; staff reset is admin-initiated (temporary password) — add self-service staff reset once email is configured.
- Rate limiter is per-instance memory; use a shared store in multi-instance deployments.
- CSP allows `'unsafe-inline'` scripts (Next.js inline runtime). Move to nonce-based CSP for stricter policy.
- Run a third-party penetration test and dependency audit (`npm audit`) before launch.

## Data protection procedures

- **Export a customer's data**: Settings → Data exports (owner) or customer detail → export (CSV).
- **Delete a customer's personal data** (on verified request): merge duplicates first, then anonymize the customer row (names, email, phone, addresses → null; keep invoices for legal retention). Record the request in the audit log.
- **Retention**: financial records are kept; messages and photos can be purged per policy; backups follow your provider's retention.
- **Backups**: hosted Postgres point-in-time recovery (Supabase/Neon/RDS) — test a restore quarterly (see `docs/DEPLOYMENT.md`). PGlite dev data lives in `./data/pglite` (copy the folder while the server is stopped).

## Legal & compliance

Policy texts, tax rates and tint-law guidance are **drafts requiring qualified human review**. The app marks legal pages as drafts until an owner records the review (Settings → Legal & policies).
