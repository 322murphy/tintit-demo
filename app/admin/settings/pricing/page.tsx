import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, Badge, DefinitionList } from "@/components/ui/primitives";
import { PricingForm } from "@/components/settings/general-forms";
import { paymentProvider } from "@/lib/integrations/payments";
import { envPresent } from "@/lib/services/settings-admin";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Pricing & payments" };

export default async function PricingSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("pricing");
  const db = await getDb();
  const pricing = await getSetting(db, ctx.orgId, "pricing");
  const provider = paymentProvider();
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Card>
          <CardBody>
            <fieldset disabled={!canEdit}>
              <PricingForm pricing={pricing} />
            </fieldset>
          </CardBody>
        </Card>
        <Card className="self-start">
          <CardHeader title="Payment provider" description="Read-only status. Keys live in environment variables." />
          <CardBody className="space-y-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              {provider === "stripe" ? <Badge tone="success">Stripe connected</Badge> : provider === "sandbox" ? <Badge tone="warning">Demo sandbox</Badge> : <Badge tone="danger">Not configured</Badge>}
            </p>
            <p className="text-xs text-muted">
              {provider === "stripe"
                ? "Customers pay deposits and invoices through Stripe Checkout. Payments are recorded only from verified webhooks."
                : provider === "sandbox"
                  ? "Demo mode: a labeled sandbox simulates checkout. No real money moves. Add Stripe keys to accept real payments."
                  : "Online payments are off. Staff can still record cash, check and terminal payments."}
            </p>
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                { label: "STRIPE_SECRET_KEY", value: envPresent("STRIPE_SECRET_KEY") ? "Set" : "Missing" },
                { label: "STRIPE_WEBHOOK_SECRET", value: envPresent("STRIPE_WEBHOOK_SECRET") ? "Set" : "Missing" },
              ]}
            />
            <Link href="/admin/settings/integrations" className="text-sm font-medium underline">
              Test the connection →
            </Link>
          </CardBody>
        </Card>
      </div>
    </SectionHeader>
  );
}
