import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { savedViews } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { CampaignForm } from "../../campaign-form";
import { normalizeSegment } from "../../constants";
import { campaignFormData } from "../form-data";

export const metadata: Metadata = { title: "New campaign" };

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ list?: string }> }) {
  const ctx = await requireStaff("marketing.create");
  const { list } = await searchParams;
  const db = await getDb();
  const data = await campaignFormData(db, ctx.orgId);
  let initialSegment = {};
  if (list && /^[0-9a-f-]{36}$/.test(list)) {
    const [v] = await db.select().from(savedViews).where(and(eq(savedViews.id, list), eq(savedViews.orgId, ctx.orgId), eq(savedViews.module, "marketing"))).limit(1);
    if (v) {
      try {
        initialSegment = normalizeSegment(JSON.parse(v.query));
      } catch {
        initialSegment = {};
      }
    }
  }
  return (
    <>
      <PageHeader title="New campaign" breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "New campaign" }]} />
      <Card>
        <CardBody>
          <CampaignForm initialSegment={initialSegment} {...data} />
        </CardBody>
      </Card>
    </>
  );
}
