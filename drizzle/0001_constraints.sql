-- Database-level double-booking protection.
-- Any two "active" appointments may not overlap on the same bay or the same technician.
-- Expired holds are flipped to status 'expired' before new bookings are inserted.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_bay_overlap"
  EXCLUDE USING gist ("bay_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("bay_id" IS NOT NULL AND "status" IN ('hold', 'pending_deposit', 'confirmed', 'checked_in', 'in_progress'));
--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_technician_overlap"
  EXCLUDE USING gist ("technician_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("technician_id" IS NOT NULL AND "status" IN ('hold', 'pending_deposit', 'confirmed', 'checked_in', 'in_progress'));
--> statement-breakpoint
-- Inventory quantities must stay sane at the row level; ledger-level negative stock is
-- prevented transactionally in lib/services/inventory.ts.
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_txn_nonzero" CHECK ("quantity" <> 0);
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_total_nonneg" CHECK ("total_cents" >= 0);
--> statement-breakpoint
ALTER TABLE "estimate_items" ADD CONSTRAINT "estimate_items_qty_nonneg" CHECK ("quantity" >= 0);
