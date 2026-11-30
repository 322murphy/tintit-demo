import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import QRCode from "qrcode";
import { getDb } from "@/lib/db";
import { filmProducts, filmRolls, inventoryItems, locations } from "@/lib/db/schema";
import { requireStaff, canAccessLocation } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/primitives";
import { PrintButton } from "@/components/ops/misc";
import { PrintChrome } from "@/components/ops/print-chrome";

export const metadata: Metadata = { title: "Roll label" };

export default async function RollLabelPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("inventory.view");
  const { id } = await params;
  const db = await getDb();
  const [row] = await db
    .select({ r: filmRolls, item: inventoryItems.name, sku: inventoryItems.sku, film: filmProducts.name, loc: locations.name })
    .from(filmRolls)
    .innerJoin(inventoryItems, eq(inventoryItems.id, filmRolls.itemId))
    .innerJoin(locations, eq(locations.id, filmRolls.locationId))
    .leftJoin(filmProducts, eq(filmProducts.id, inventoryItems.filmProductId))
    .where(and(eq(filmRolls.id, id), eq(filmRolls.orgId, ctx.orgId)))
    .limit(1);
  if (!row || !canAccessLocation(ctx, row.r.locationId)) notFound();
  const qr = await QRCode.toDataURL(row.r.code, { margin: 1, width: 320, errorCorrectionLevel: "M" });

  return (
    <>
      <PrintChrome />
      <div className="no-print">
        <PageHeader
          breadcrumbs={[{ label: "Inventory", href: "/admin/inventory?tab=rolls" }, { label: `Roll ${row.r.code}`, href: `/admin/inventory/rolls/${row.r.id}` }, { label: "Label" }]}
          title={`Label — ${row.r.code}`}
          description="4 × 2 in label. The QR code encodes the roll code, which installers scan in the installer app."
          actions={<PrintButton label="Print label" variant="primary" />}
        />
      </div>
      <div className="print-doc mx-auto flex w-[4in] items-center gap-3 rounded-lg border-2 border-black bg-white p-3 text-black" style={{ height: "2in" }}>
        <img src={qr} alt={`QR code for roll ${row.r.code}`} className="h-[1.6in] w-[1.6in] shrink-0" />
        <div className="min-w-0 leading-tight">
          <p className="font-mono text-2xl font-extrabold tracking-tight">{row.r.code}</p>
          <p className="mt-1 text-sm font-bold">{row.film ?? row.item}</p>
          <p className="text-xs">
            {row.r.widthIn}&quot; × {row.r.originalLengthFt} ft
          </p>
          <p className="text-xs">Lot {row.r.lotNumber ?? "—"}</p>
          <p className="mt-1 text-[10px] text-neutral-600">
            {row.sku} · {row.loc}
          </p>
        </div>
      </div>
    </>
  );
}
