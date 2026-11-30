import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, sql } from "drizzle-orm";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { getDb } from "@/lib/db";
import { cmsPages, coveragePrices, filmManufacturers, filmProducts, installationBays, packages, serviceCategories, services, users, vehicleClasses } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";
import { getLocations } from "@/lib/services/core";
import { getOnboarding, integrationOverview, isOwner } from "@/lib/services/settings-admin";
import { listMediaOptions } from "@/lib/services/cms";
import { Card, CardBody, CardHeader, Badge, Alert, DataTable, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { ActionButton } from "@/components/settings/action-button";
import { ONBOARDING_STEPS, onboardingIndex } from "@/components/settings/onboarding-steps";
import { BrandingForm, CompanyForm, LegalReviewForm, PolicyTextForm, PricingForm } from "@/components/settings/general-forms";
import { BayForm, BookingRulesForm, LocationForm, TaxForm } from "@/components/settings/location-forms";
import { FilmForm, PackageForm, PriceGridForm, ServiceTogglesForm } from "@/components/settings/catalog-forms";
import { coverageLabel } from "@/lib/catalog/coverage";
import { formatCents, percentLabel } from "@/lib/money";
import { titleCase } from "@/lib/utils";
import { setOnboardingStep, testIntegrationAction } from "@/app/admin/settings/actions";

export async function generateMetadata({ params }: { params: Promise<{ step: string }> }): Promise<Metadata> {
  const { step } = await params;
  return { title: ONBOARDING_STEPS.find((s) => s.key === step)?.title ?? "Setup" };
}

export default async function OnboardingStepPage({ params, searchParams }: { params: Promise<{ step: string }>; searchParams: Promise<{ loc?: string }> }) {
  const ctx = await requireStaff("settings.update");
  const { step } = await params;
  const { loc: locParam } = await searchParams;
  const idx = onboardingIndex(step);
  if (idx < 0) notFound();
  const meta = ONBOARDING_STEPS[idx];
  const prev = ONBOARDING_STEPS[idx - 1];
  const next = ONBOARDING_STEPS[idx + 1];
  const nextHref = next ? `/admin/onboarding/${next.key}` : "/admin/onboarding";
  const onboarding = { step: meta.key, nextHref };
  const db = await getDb();
  const ob = await getOnboarding(db, ctx.orgId);
  const done = ob.completed.includes(meta.key);
  const s = await getSettings(db, ctx.orgId);
  const locs = await getLocations(db, ctx.orgId, { ids: ctx.locationIds });
  const loc = locs.find((l) => l.id === locParam) ?? locs.find((l) => l.isActive) ?? locs[0];
  const locSwitcher = (path: string) =>
    locs.length > 1 ? (
      <nav aria-label="Location" className="mb-4 flex flex-wrap gap-1">
        {locs.map((l) => (
          <Link key={l.id} href={`${path}?loc=${l.id}`} className={`rounded-full px-3 py-1 text-xs ${l.id === loc?.id ? "bg-brand text-brand-ink" : "bg-surface-3 text-muted hover:text-fg"}`}>
            {l.name}
          </Link>
        ))}
      </nav>
    ) : null;
  const markDone = (label = "Mark step complete") => (
    <ActionButton action={setOnboardingStep} fields={{ step: meta.key, done: "true" }} variant="primary" size="md" redirectTo={nextHref}>
      {label}
    </ActionButton>
  );
  const path = `/admin/onboarding/${meta.key}`;

  let body: React.ReactNode;
  switch (meta.key) {
    case "identity":
      body = <CompanyForm company={s.company} onboarding={onboarding} />;
      break;
    case "branding":
      body = <BrandingForm branding={s.branding} logoUrl={s.company.logoUrl} faviconUrl={s.company.faviconUrl} media={await listMediaOptions(db, ctx.orgId)} onboarding={onboarding} />;
      break;
    case "locations":
      body = loc ? (
        <>
          {locSwitcher(path)}
          <LocationForm key={loc.id} location={loc} defaultTimezone={s.regional.timezone} onboarding={onboarding} />
          {ctx.locationIds === null ? (
            <p className="mt-4 text-sm">
              <Link className="font-medium underline" href="/admin/settings/locations/new">
                Add another location
              </Link>
            </p>
          ) : null}
        </>
      ) : (
        <LocationForm defaultTimezone={s.regional.timezone} onboarding={onboarding} />
      );
      break;
    case "employees": {
      const staff = await db.select({ role: users.roleKey, n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).groupBy(users.roleKey);
      body = (
        <div className="space-y-4">
          <p className="text-sm text-muted">Invite each team member with the right role and location access. Installers also need skills (automotive, windshield, architectural) so the scheduler can assign the right person.</p>
          <ul className="flex flex-wrap gap-2">
            {staff.map((r) => (
              <li key={r.role}>
                <Badge>
                  {titleCase(r.role)}: {r.n}
                </Badge>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <LinkButton href="/admin/employees" variant="outline">
              Open Employees
            </LinkButton>
            {isOwner(ctx) || ctx.permissions.includes("settings.approve") ? (
              <LinkButton href="/admin/settings/roles" variant="outline">
                Review roles & permissions
              </LinkButton>
            ) : null}
            {markDone("My team is set up")}
          </div>
        </div>
      );
      break;
    }
    case "services": {
      const cats = await db.select().from(serviceCategories).where(eq(serviceCategories.orgId, ctx.orgId)).orderBy(asc(serviceCategories.position));
      const rows = await db.select().from(services).where(eq(services.orgId, ctx.orgId)).orderBy(asc(services.position));
      body = <ServiceTogglesForm groups={cats.map((c) => ({ name: c.name, services: rows.filter((r) => r.categoryId === c.id) }))} onboarding={onboarding} />;
      break;
    }
    case "films": {
      const mfrs = await db.select().from(filmManufacturers).where(eq(filmManufacturers.orgId, ctx.orgId)).orderBy(asc(filmManufacturers.name));
      const films = await db.select().from(filmProducts).where(eq(filmProducts.orgId, ctx.orgId)).orderBy(asc(filmProducts.position));
      body = (
        <div className="space-y-6">
          <DataTable
            rows={films}
            rowKey={(f) => f.id}
            empty={<EmptyState title="No films yet" description="Add the first film line below." />}
            columns={[
              { key: "n", header: "Film", cell: (f) => <span className="font-medium">{f.name} {f.isSample ? <Badge tone="warning">Sample</Badge> : null}</span> },
              { key: "t", header: "Technology", cell: (f) => titleCase(f.technology) },
              { key: "s", header: "Specs", cell: (f) => (f.specVerified ? <Badge tone="success">Verified</Badge> : <Badge>Hidden until verified</Badge>) },
            ]}
          />
          {films.length ? <div className="flex flex-wrap gap-2">{markDone("These are the films I install")} <LinkButton href="/admin/settings/films" variant="outline">Edit films in Settings</LinkButton></div> : null}
          <Card>
            <CardHeader title="Add a film" />
            <CardBody>
              <FilmForm manufacturers={mfrs} onboarding={onboarding} />
            </CardBody>
          </Card>
        </div>
      );
      break;
    }
    case "pricing": {
      const classes = await db.select().from(vehicleClasses).where(eq(vehicleClasses.orgId, ctx.orgId)).orderBy(asc(vehicleClasses.position));
      const pkgs = await db.select().from(packages).where(eq(packages.orgId, ctx.orgId)).orderBy(asc(packages.position));
      const cls = classes.find((c) => c.key === "sedan") ?? classes[0];
      const rows = cls ? await db.select().from(coveragePrices).where(and(eq(coveragePrices.orgId, ctx.orgId), eq(coveragePrices.vehicleClassId, cls.id))) : [];
      const defaults = Object.fromEntries(rows.filter((r) => r.locationId === null).map((r) => [r.coverageKey, { priceCents: r.priceCents, removalPriceCents: r.removalPriceCents, laborMinutes: r.laborMinutes }]));
      body = (
        <div className="space-y-6">
          <p className="text-sm text-muted">
            {classes.length} vehicle classes and {pkgs.length} packages are configured. Review the base price grid for {cls?.name ?? "your most common class"} below; other classes, location overrides and packages are in{" "}
            <Link href="/admin/settings/vehicle-pricing" className="font-medium underline">
              Settings → Vehicle classes & pricing
            </Link>
            .
          </p>
          {pkgs.length ? (
            <DataTable
              rows={pkgs}
              rowKey={(p) => p.id}
              columns={[
                { key: "n", header: "Package", cell: (p) => <span className="font-medium">{p.name}</span> },
                { key: "c", header: "Includes", cell: (p) => <span className="text-xs">{p.coverageKeys.map(coverageLabel).join(", ")}</span> },
                { key: "d", header: "Discount", cell: (p) => (p.discountCents ? formatCents(p.discountCents) : "—") },
              ]}
            />
          ) : (
            <Card>
              <CardHeader title="Add your first package" />
              <CardBody>
                <PackageForm />
              </CardBody>
            </Card>
          )}
          {cls ? <PriceGridForm classId={cls.id} locationId={null} current={defaults} defaults={defaults} onboarding={onboarding} /> : <EmptyState title="Add a vehicle class first" action={<LinkButton href="/admin/settings/vehicle-pricing?tab=classes">Add classes</LinkButton>} />}
        </div>
      );
      break;
    }
    case "bays": {
      const bays = loc ? await db.select().from(installationBays).where(eq(installationBays.locationId, loc.id)).orderBy(asc(installationBays.position)) : [];
      body = loc ? (
        <div className="space-y-4">
          {locSwitcher(path)}
          <DataTable
            rows={bays}
            rowKey={(b) => b.id}
            empty={<EmptyState title={`No bays at ${loc.name}`} description="Online booking needs at least one active bay." />}
            columns={[
              { key: "n", header: "Bay", cell: (b) => <span className="font-medium">{b.name}</span> },
              { key: "c", header: "Capabilities", cell: (b) => b.capabilities.join(", ") || "—" },
              { key: "s", header: "Status", cell: (b) => (b.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>) },
            ]}
          />
          <Card>
            <CardHeader title={`Add a bay to ${loc.name}`} />
            <CardBody>
              <BayForm locationId={loc.id} nextPosition={bays.length} />
            </CardBody>
          </Card>
          {bays.length ? markDone("Bays are set up") : null}
        </div>
      ) : (
        <EmptyState title="Add a location first" />
      );
      break;
    }
    case "durations":
      body = loc ? (
        <>
          {locSwitcher(path)}
          <p className="mb-4 text-sm text-muted">Appointment length comes from each quote (labor minutes × vehicle class multiplier). These rules control which start times customers see at {loc.name}.</p>
          <BookingRulesForm key={loc.id} location={loc} onboarding={onboarding} />
        </>
      ) : (
        <EmptyState title="Add a location first" />
      );
      break;
    case "deposit":
      body = <PricingForm pricing={s.pricing} onboarding={onboarding} depositOnly />;
      break;
    case "warranty":
      body = <PolicyTextForm field="warrantyPolicy" label="Warranty policy" value={s.policies.warrantyPolicy} rows={8} hint="Per-film warranty labels and durations are set on each film product." onboarding={onboarding} />;
      break;
    case "tax":
      body = loc ? (
        <>
          {locSwitcher(path)}
          <p className="mb-3 text-sm text-muted">Current rates: {locs.map((l) => `${l.name} ${percentLabel(l.taxRateBps)}`).join(" · ")}</p>
          <TaxForm key={loc.id} location={loc} onboarding={onboarding} />
        </>
      ) : (
        <EmptyState title="Add a location first" />
      );
      break;
    case "payments":
    case "email":
    case "sms": {
      const provider = meta.key === "payments" ? "stripe" : meta.key === "email" ? "resend" : "twilio";
      const it = (await integrationOverview(db, ctx.orgId)).find((i) => i.key === provider)!;
      const canTest = isOwner(ctx) || ctx.permissions.includes("settings.approve");
      body = (
        <div className="space-y-4">
          <p className="text-sm">
            {it.configured ? <Badge tone="success">Configured</Badge> : <Badge tone="warning">Not configured</Badge>} <span className="ml-2 text-muted">{it.purpose}</span>
          </p>
          <div>
            <p className="mb-1 text-xs font-medium text-muted">Set these environment variables on the server, then restart:</p>
            <ul className="flex flex-wrap gap-1.5">
              {it.envStatus.map((e) => (
                <li key={e.name} className="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-xs">
                  <span className={e.present ? "text-success" : "text-faint"} aria-hidden>
                    {e.present ? "● " : "○ "}
                  </span>
                  {e.name}
                  <span className="sr-only">{e.present ? " (set)" : " (missing)"}</span>
                </li>
              ))}
            </ul>
          </div>
          {!it.configured ? (
            <Alert tone="info">
              {meta.key === "payments"
                ? "Until Stripe is connected, online deposits use the clearly labeled demo sandbox (demo mode only) and staff can record in-person payments."
                : `Until ${it.name} is connected, messages are recorded in the inbox as “not configured” and are not delivered.`}
            </Alert>
          ) : null}
          <div className="flex flex-wrap items-start gap-2">
            {canTest ? (
              <ActionButton action={testIntegrationAction} fields={{ provider }} size="md" pendingLabel="Testing…" showMessage>
                Test connection
              </ActionButton>
            ) : null}
            {markDone(it.configured ? "Mark step complete" : "Continue without it for now")}
          </div>
        </div>
      );
      break;
    }
    case "website": {
      const pages = await db.select({ id: cmsPages.id, title: cmsPages.title, slug: cmsPages.slug, status: cmsPages.status, kind: cmsPages.kind }).from(cmsPages).where(eq(cmsPages.orgId, ctx.orgId)).orderBy(asc(cmsPages.navPosition)).limit(12);
      body = (
        <div className="space-y-4">
          <p className="text-sm text-muted">The starter website contains no fabricated reviews, credentials or statistics. Replace placeholder text and photos with your own before launch.</p>
          <DataTable
            rows={pages}
            rowKey={(p) => p.id}
            rowHref={(p) => `/admin/cms/pages/${p.id}`}
            columns={[
              { key: "t", header: "Page", cell: (p) => p.title },
              { key: "k", header: "Type", cell: (p) => titleCase(p.kind) },
              { key: "s", header: "Status", cell: (p) => <Badge tone={p.status === "published" ? "success" : "neutral"}>{titleCase(p.status)}</Badge> },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            <LinkButton href="/admin/cms" variant="outline">
              Open Website CMS
            </LinkButton>
            {markDone("Website content reviewed")}
          </div>
        </div>
      );
      break;
    }
    case "legal":
      body = (
        <div className="space-y-4">
          <Alert tone="warning" title="Drafts require qualified review">
            Privacy policy, terms, cancellation/refund and warranty texts are generic starting points. Edit them in{" "}
            <Link href="/admin/settings/legal" className="font-medium underline">
              Settings → Legal & policies
            </Link>
            , then record who reviewed them.
          </Alert>
          {s.policies.legalReviewedAt ? <p className="text-sm">Last review: {s.policies.legalReviewedAt}</p> : null}
          <LegalReviewForm onboarding={onboarding} />
        </div>
      );
      break;
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            Step {idx + 1}: {meta.title} {done ? <Badge tone="success"><CheckCircle2 className="size-3" aria-hidden /> Done</Badge> : null}
          </span>
        }
        description={meta.description}
      />
      <CardBody>{body}</CardBody>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:px-5">
        {prev ? (
          <LinkButton href={`/admin/onboarding/${prev.key}`} variant="ghost" size="sm">
            <ArrowLeft className="size-4" aria-hidden /> Back
          </LinkButton>
        ) : (
          <span />
        )}
        <span className="flex items-center gap-2">
          {done ? (
            <ActionButton action={setOnboardingStep} fields={{ step: meta.key, done: "false" }} variant="ghost" size="sm">
              Mark incomplete
            </ActionButton>
          ) : null}
          <LinkButton href={nextHref} variant="outline" size="sm">
            {next ? "Skip for now" : "Finish later"} <ArrowRight className="size-4" aria-hidden />
          </LinkButton>
        </span>
      </div>
    </Card>
  );
}
