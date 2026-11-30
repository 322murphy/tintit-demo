 
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, Camera } from "lucide-react";
import { getDb } from "@/lib/db";
import { filmProducts, jobs, vehicles, warranties } from "@/lib/db/schema";
import { requireCustomer } from "@/lib/auth/session";
import { JOB_STAGES, jobStageIndex } from "@/lib/services/portal";
import { filesFor } from "@/lib/services/files";
import { orgTimezone } from "@/lib/services/core";
import { coverageLabel, FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { JobProgress } from "@/components/portal/job-progress";
import { OpenDoc, PortalCard } from "@/components/portal/open-doc";

export const metadata = { title: "Job status" };

export default async function PortalJobPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCustomer();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.orgId, ctx.orgId), eq(jobs.customerId, ctx.customerId))).limit(1);
  if (!job) notFound();
  const [vehicle] = job.vehicleId ? await db.select().from(vehicles).where(eq(vehicles.id, job.vehicleId)).limit(1) : [null];
  const [film] = job.filmProductId ? await db.select().from(filmProducts).where(eq(filmProducts.id, job.filmProductId)).limit(1) : [null];
  const [warranty] = await db.select({ id: warranties.id, number: warranties.number }).from(warranties).where(and(eq(warranties.jobId, job.id), eq(warranties.customerId, ctx.customerId))).limit(1);
  const photos = (await filesFor(db, ctx.orgId, "job", job.id, { customerVisibleOnly: true })).filter((f) => f.mime.startsWith("image/"));
  const tz = await orgTimezone(db, ctx.orgId);
  const idx = jobStageIndex(job.status);

  return (
    <div className="space-y-6">
      <Link href="/portal" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> Overview
      </Link>
      <div>
        <p className="font-mono text-xs text-muted">{job.number}</p>
        <h1 className="font-display text-3xl font-bold uppercase leading-none">{vehicle ? vehicleLabel(vehicle) : job.title}</h1>
      </div>
      <PortalCard title="Progress">
        <JobProgress stages={JOB_STAGES} index={idx} />
        <p className="mt-5 text-sm text-muted">
          {idx === 0 && job.scheduledStart ? `Scheduled for ${formatInTz(job.scheduledStart, tz, "datetime")}.` : null}
          {idx === 5 ? "Your vehicle is ready! Bring your keys and we'll walk you through aftercare." : null}
          {idx >= 6 ? `Delivered${job.deliveredAt ? ` ${formatInTz(job.deliveredAt, tz, "date")}` : ""}. Thanks for choosing us!` : null}
          {idx > 0 && idx < 5 ? "Our team is working on it — we'll text you when it's ready." : null}
        </p>
      </PortalCard>
      <PortalCard title="Details">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted">Film</dt>
            <dd className="font-medium">{film ? `${film.name} (${FILM_TECHNOLOGY_LABELS[film.technology] ?? film.technology})` : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Shade</dt>
            <dd className="font-medium">{job.vlt !== null ? `${job.vlt}%` : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted">Coverage</dt>
            <dd className="font-medium">{job.coverage.length ? job.coverage.map(coverageLabel).join(", ") : "—"}</dd>
          </div>
        </dl>
        {warranty ? (
          <div className="mt-5">
            <OpenDoc kind="warranty" id={warranty.id} variant="primary">
              View warranty {warranty.number}
            </OpenDoc>
          </div>
        ) : null}
      </PortalCard>
      <PortalCard title="Photos">
        {photos.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((p) => (
              <li key={p.id}>
                <a href={`/api/files/${p.id}`} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl border border-border">
                  <img src={`/api/files/${p.id}`} alt={p.caption ?? `Job photo ${p.stage ?? ""}`.trim()} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                </a>
                {p.caption || p.stage ? <p className="mt-1 text-xs text-muted">{p.caption ?? p.stage}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Camera className="size-4" aria-hidden /> Photos your installer shares will appear here.
          </p>
        )}
      </PortalCard>
    </div>
  );
}
