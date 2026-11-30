import type { Metadata } from "next";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLogs, users } from "@/lib/db/schema";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, DataTable, Badge, EmptyState, DefinitionList } from "@/components/ui/primitives";
import { ConfirmSubmit } from "@/components/ui/dialog";
import { formatInTz } from "@/lib/dates";
import { signOutEverywhere } from "../actions";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Security" };

export default async function SecuritySettingsPage() {
  const { ctx, section, canEdit } = await requireSection("security");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const [me] = await db.select().from(users).where(eq(users.id, ctx.userId)).limit(1);
  const signins = await db
    .select({ a: auditLogs, name: users.name, email: users.email })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .where(and(eq(auditLogs.orgId, ctx.orgId), inArray(auditLogs.action, ["auth.login", "auth.login_failed", "auth.sign_out_all", "auth.logout"])))
    .orderBy(desc(auditLogs.createdAt))
    .limit(40);
  const staff = await db.select({ mfa: users.mfaEnabled }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true)));
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Session policy" />
          <CardBody>
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                { label: "Staff sessions", value: "Expire after 12 hours. Signed, HTTP-only, SameSite=Lax cookies (Secure in production)." },
                { label: "Customer & partner sessions", value: "Expire after 14 days; portal sign-in uses single-use email links." },
                { label: "Revocation", value: "Deactivating a user or signing out everywhere invalidates every session immediately on the next request." },
                { label: "Authorization", value: "Every page and action re-checks the user's role permissions and location access on the server." },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Passwords & MFA" />
          <CardBody className="space-y-4">
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                { label: "Storage", value: "Passwords are stored only as bcrypt hashes." },
                { label: "Brute-force protection", value: "Sign-in is limited to 8 attempts per 15 minutes per email and IP address; failures are logged below." },
                { label: "Recommended policy", value: "Use unique passwords of 12+ characters or a password manager. Deactivate accounts as soon as someone leaves." },
                { label: "Multi-factor authentication", value: <span><Badge tone="warning">Integration-ready, not enabled</Badge> <span className="text-xs text-muted">{staff.filter((s) => s.mfa).length} of {staff.length} staff enrolled</span></span> },
              ]}
            />
          </CardBody>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader
            title="Your sessions"
            description={`Signed in as ${me?.email ?? ctx.email}${me?.lastLoginAt ? ` · last sign-in ${formatInTz(me.lastLoginAt, tz)}` : ""}`}
            actions={
              <form action={signOutEverywhere}>
                <ConfirmSubmit message="Sign out of every browser and device, including this one?" variant="outline">
                  Sign out all my sessions
                </ConfirmSubmit>
              </form>
            }
          />
          <CardBody>
            <p className="text-sm text-muted">Use this if you signed in on a shared computer or think your password was exposed. You will need to sign in again here.</p>
          </CardBody>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Recent sign-in activity" description="From the audit log." />
          <DataTable
            className="rounded-none border-0"
            rows={signins}
            rowKey={(r) => r.a.id}
            empty={<EmptyState title="No sign-in events recorded yet" />}
            columns={[
              { key: "t", header: "When", cell: (r) => <span className="text-xs">{formatInTz(r.a.createdAt, tz)}</span> },
              { key: "e", header: "Event", cell: (r) => (r.a.action === "auth.login_failed" ? <Badge tone="danger">Failed sign-in</Badge> : r.a.action === "auth.login" ? <Badge tone="success">Signed in</Badge> : <Badge>{r.a.action.replace("auth.", "").replace(/_/g, " ")}</Badge>) },
              { key: "u", header: "User", cell: (r) => <span className="text-sm">{r.name ?? r.a.summary}</span> },
              { key: "ip", header: "IP", cell: (r) => <span className="font-mono text-xs">{r.a.ip ?? "—"}</span> },
            ]}
          />
        </Card>
      </div>
    </SectionHeader>
  );
}
