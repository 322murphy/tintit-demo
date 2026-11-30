import type { Metadata } from "next";
import { asc, eq, notInArray, and } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { roles } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { Card, CardBody } from "@/components/ui/primitives";
import { NotificationsForm } from "@/components/settings/general-forms";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("notifications");
  const db = await getDb();
  const s = await getSettings(db, ctx.orgId);
  const roleRows = await db.select({ key: roles.key, name: roles.name }).from(roles).where(and(eq(roles.orgId, ctx.orgId), notInArray(roles.key, ["customer", "partner"]))).orderBy(asc(roles.name));
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Card>
        <CardBody>
          <fieldset disabled={!canEdit}>
            <NotificationsForm n={s.notifications} reviews={s.reviews} roles={roleRows} />
          </fieldset>
        </CardBody>
      </Card>
    </SectionHeader>
  );
}
