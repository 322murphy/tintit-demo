import { Plus } from "lucide-react";
import type { discounts } from "@/lib/db/schema";
import { Card, CardHeader, DataTable, Badge, EmptyState } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { formatCents, percentLabel } from "@/lib/money";
import { toggleDiscount } from "@/app/admin/settings/catalog-actions";
import { ActionButton } from "./action-button";
import { DiscountForm } from "./catalog-forms";

type Discount = typeof discounts.$inferSelect;

function window(d: Discount) {
  const f = (x: Date) => x.toISOString().slice(0, 10);
  if (!d.startsAt && !d.endsAt) return "Always";
  return `${d.startsAt ? f(d.startsAt) : "…"} → ${d.endsAt ? f(d.endsAt) : "…"}`;
}

function state(d: Discount, now = new Date()) {
  if (!d.isActive) return <Badge>Inactive</Badge>;
  if (d.endsAt && d.endsAt < now) return <Badge>Expired</Badge>;
  if (d.startsAt && d.startsAt > now) return <Badge tone="info">Scheduled</Badge>;
  if (d.maxRedemptions !== null && d.redemptions >= d.maxRedemptions) return <Badge tone="warning">Used up</Badge>;
  return <Badge tone="success">Live</Badge>;
}

/** Discount codes table shared by Settings → Vehicle pricing and Marketing → Discount codes. */
export function DiscountsCard({ rows, canEdit }: { rows: Discount[]; canEdit: boolean }) {
  return (
    <Card>
      <CardHeader
        title="Discount codes"
        description="Codes customers enter in the instant quote or that staff apply to estimates."
        actions={
          canEdit ? (
            <Dialog trigger={<><Plus className="size-4" aria-hidden /> New code</>} title="Create a discount code" triggerVariant="primary">
              <DiscountForm />
            </Dialog>
          ) : null
        }
      />
      <DataTable
        className="rounded-none border-0"
        rows={rows}
        rowKey={(d) => d.id}
        empty={<EmptyState title="No discount codes" description="Create a code for a promotion or campaign." />}
        columns={[
          { key: "c", header: "Code", cell: (d) => <span className="font-mono text-sm font-semibold">{d.code}</span> },
          { key: "n", header: "Name", cell: (d) => <span className="text-sm">{d.name}</span> },
          { key: "v", header: "Value", cell: (d) => <span className="tabular">{d.kind === "percent" ? percentLabel(d.value) : formatCents(d.value)}</span> },
          { key: "m", header: "Min. subtotal", cell: (d) => <span className="tabular text-xs">{d.minSubtotalCents ? formatCents(d.minSubtotalCents) : "—"}</span> },
          { key: "w", header: "Window", cell: (d) => <span className="text-xs">{window(d)}</span> },
          { key: "r", header: "Redeemed", className: "tabular", cell: (d) => `${d.redemptions}${d.maxRedemptions !== null ? ` / ${d.maxRedemptions}` : ""}` },
          { key: "s", header: "Status", cell: (d) => state(d) },
          {
            key: "a",
            header: "",
            className: "text-right",
            cell: (d) =>
              canEdit ? (
                <span className="flex justify-end gap-2">
                  <Dialog trigger="Edit" title={`Edit ${d.code}`} triggerSize="xs">
                    <DiscountForm d={d} />
                  </Dialog>
                  <ActionButton action={toggleDiscount} fields={{ id: d.id, isActive: d.isActive ? "false" : "true" }} variant="ghost">
                    {d.isActive ? "Deactivate" : "Activate"}
                  </ActionButton>
                </span>
              ) : null,
          },
        ]}
      />
    </Card>
  );
}
