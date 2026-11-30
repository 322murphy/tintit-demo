import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { globalSearch } from "@/lib/services/search";
import { Card, CardHeader, EmptyState, PageHeader, StatusBadge, strParam } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  const params = await searchParams;
  const q = strParam(params.q) ?? "";
  const db = await getDb();
  const groups = q.length >= 2 ? await globalSearch(db, { orgId: ctx.orgId, locationIds: await scopedLocationIds(ctx), allowed: (p) => can(ctx, p) }, q) : [];
  const withHits = groups.filter((g) => g.hits.length);
  const total = withHits.reduce((s, g) => s + g.hits.length, 0);
  const searched = groups.map((g) => g.label);

  return (
    <>
      <PageHeader title="Search" description={q ? `${total} result${total === 1 ? "" : "s"} for “${q}”` : "Find customers, vehicles, leads, estimates, jobs, invoices and warranties."} />
      <form action="/admin/search" method="get" role="search" className="mb-6 flex max-w-2xl gap-2">
        <label htmlFor="search-q" className="sr-only">
          Search
        </label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input id="search-q" name="q" type="search" defaultValue={q} autoFocus placeholder="Name, phone, email, VIN, plate, EST-1001, JOB-1001, INV-1001…" className="h-11 w-full rounded-lg border border-border-strong bg-surface pl-9 pr-3 text-sm" />
        </div>
        <button type="submit" className="h-11 rounded-lg bg-brand px-5 text-sm font-semibold text-brand-ink">
          Search
        </button>
      </form>

      {q.length > 0 && q.length < 2 ? <p className="text-sm text-muted">Type at least two characters.</p> : null}
      {q.length >= 2 && withHits.length === 0 ? (
        <EmptyState icon={Search} title={`No results for “${q}”`} description={searched.length ? `Searched ${searched.join(", ").toLowerCase()}. Try a phone number, last name, VIN or document number.` : "Your role doesn't have access to any searchable modules."} />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {withHits.map((g) => (
          <Card key={g.key}>
            <CardHeader
              title={`${g.label} (${g.hits.length}${g.hits.length === 8 ? "+" : ""})`}
              actions={
                <Link href={g.viewAll} className="text-xs text-muted hover:text-fg hover:underline">
                  View all in {g.label.toLowerCase()} →
                </Link>
              }
            />
            <ul className="divide-y divide-border">
              {g.hits.map((h) => (
                <li key={h.id}>
                  <Link href={h.href} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-surface-2 sm:px-5">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-fg">{h.title}</span>
                      {h.subtitle ? <span className="block truncate text-xs text-muted">{h.subtitle}</span> : null}
                    </span>
                    {h.status ? <StatusBadge status={h.status} /> : h.meta ? <span className="shrink-0 text-xs text-faint">{h.meta}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      {q.length >= 2 && searched.length ? <p className="mt-6 text-xs text-faint">Searched: {searched.join(", ")}. Results are limited to modules and locations your role can access.</p> : null}
    </>
  );
}
