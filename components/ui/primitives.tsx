import Link from "next/link";
import { ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { cn, titleCase } from "@/lib/utils";

export function Card({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-xl border border-border bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)]", className)} {...props}>
      {children}
    </div>
  );
}

export function CardHeader({ title, description, actions, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5", className)}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
        {description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("px-4 py-4 sm:px-5", className)}>{children}</div>;
}

export type Tone = "neutral" | "brand" | "success" | "warning" | "danger" | "info";

const toneClass: Record<Tone, string> = {
  neutral: "bg-surface-3 text-muted",
  brand: "bg-brand/15 text-fg ring-1 ring-brand/40",
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
  info: "bg-info-bg text-info",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", toneClass[tone], className)}>{children}</span>;
}

const STATUS_TONES: Record<string, Tone> = {
  // generic
  active: "success",
  inactive: "neutral",
  draft: "neutral",
  published: "success",
  pending: "warning",
  // estimates
  sent: "info",
  viewed: "brand",
  accepted: "success",
  declined: "danger",
  expired: "neutral",
  superseded: "neutral",
  converted: "success",
  // appointments
  hold: "warning",
  pending_deposit: "warning",
  confirmed: "success",
  checked_in: "info",
  in_progress: "brand",
  completed: "success",
  cancelled: "neutral",
  no_show: "danger",
  // jobs
  awaiting_deposit: "warning",
  scheduled: "info",
  inspection_complete: "info",
  ready_for_production: "info",
  tint_removal: "brand",
  preparation: "brand",
  installation: "brand",
  quality_inspection: "warning",
  correction_required: "danger",
  ready_for_pickup: "success",
  delivered: "success",
  closed: "neutral",
  // invoices / payments
  unpaid: "warning",
  partially_paid: "info",
  paid: "success",
  overdue: "danger",
  void: "neutral",
  refunded: "neutral",
  succeeded: "success",
  failed: "danger",
  partially_refunded: "info",
  // messages
  received: "info",
  delivered_msg: "success",
  not_configured: "warning",
  test_mode: "neutral",
  blocked_consent: "danger",
  queued: "neutral",
  // claims
  submitted: "warning",
  under_review: "info",
  inspection_scheduled: "info",
  approved: "success",
  denied: "danger",
  awaiting_manufacturer: "warning",
  replacement_scheduled: "info",
  resolved: "success",
  // leads / tasks / PO
  open: "info",
  won: "success",
  lost: "danger",
  todo: "neutral",
  done: "success",
  pending_approval: "warning",
  partial: "info",
  in_stock: "success",
  in_use: "info",
  depleted: "neutral",
  damaged: "danger",
  running: "info",
  skipped: "neutral",
};

export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  return (
    <Badge tone={STATUS_TONES[status] ?? "neutral"} className={className}>
      {label ?? titleCase(status)}
    </Badge>
  );
}

export function EmptyState({ title, description, action, icon: Icon = Inbox, className }: { title: string; description?: React.ReactNode; action?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong px-6 py-12 text-center", className)}>
      <Icon className="mb-3 size-8 text-faint" aria-hidden />
      <p className="text-sm font-semibold text-fg">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Stat({ label, value, hint, trend, href, className }: { label: string; value: React.ReactNode; hint?: React.ReactNode; trend?: { value: string; up: boolean } | null; href?: string; className?: string }) {
  const inner = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="tabular mt-1.5 text-2xl font-semibold text-fg">{value}</p>
      <div className="mt-1 flex items-center gap-2 text-xs text-muted">
        {trend ? <span className={trend.up ? "text-success" : "text-danger"}>{trend.value}</span> : null}
        {hint}
      </div>
    </>
  );
  const cls = cn("block rounded-xl border border-border bg-surface p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]", href && "transition-colors hover:border-border-strong", className);
  return href ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

export function PageHeader({ title, description, actions, breadcrumbs, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; breadcrumbs?: { label: string; href?: string }[]; className?: string }) {
  return (
    <div className={cn("mb-6", className)}>
      {breadcrumbs?.length ? (
        <nav aria-label="Breadcrumb" className="mb-2 text-xs text-muted">
          <ol className="flex flex-wrap items-center gap-1">
            {breadcrumbs.map((b, i) => (
              <li key={i} className="flex items-center gap-1">
                {i > 0 ? <ChevronRight className="size-3" aria-hidden /> : null}
                {b.href ? (
                  <Link href={b.href} className="hover:text-fg hover:underline">
                    {b.label}
                  </Link>
                ) : (
                  <span aria-current="page">{b.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">{title}</h1>
          {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

export function Alert({ tone = "info", title, children, className }: { tone?: Exclude<Tone, "neutral" | "brand"> | "brand"; title?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  const cls = { info: "bg-info-bg text-info", success: "bg-success-bg text-success", warning: "bg-warning-bg text-warning", danger: "bg-danger-bg text-danger", brand: "bg-brand/10 text-fg ring-1 ring-brand/30" }[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("rounded-lg px-4 py-3 text-sm", cls, className)}>
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className={cn(title && "mt-0.5", "opacity-90")}>{children}</div> : null}
    </div>
  );
}

export function DefinitionList({ items, className }: { items: { label: string; value: React.ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2", className)}>
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-xs text-muted">{i.label}</dt>
          <dd className="mt-0.5 break-words text-fg">{i.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ───────────────────────────── Tables ───────────────────────────── */

export type Column<T> = { key: string; header: React.ReactNode; cell: (row: T) => React.ReactNode; className?: string; headerClassName?: string };

export function DataTable<T>({ columns, rows, rowKey, empty, rowHref, className }: { columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; empty?: React.ReactNode; rowHref?: (row: T) => string; className?: string }) {
  if (!rows.length) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return (
    <div className={cn("overflow-x-auto rounded-xl border border-border bg-surface scroll-thin", className)}>
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-border bg-surface-2 text-xs uppercase tracking-wide text-muted">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn("px-4 py-2.5 font-medium", c.headerClassName)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => {
            const href = rowHref?.(row);
            return (
              <tr key={rowKey(row)} className={cn("align-middle", href && "group relative hover:bg-surface-2")}>
                {columns.map((c, i) => (
                  <td key={c.key} className={cn("px-4 py-3", c.className)}>
                    {href && i === 0 ? (
                      <Link href={href} className="font-medium text-fg after:absolute after:inset-0 group-hover:underline">
                        {c.cell(row)}
                      </Link>
                    ) : (
                      <div className={href ? "relative z-10" : undefined}>{c.cell(row)}</div>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Builds a URL preserving existing search params. */
export function withParams(path: string, params: Record<string, string | number | undefined | null>, current?: Record<string, string | string[] | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(current ?? {})) if (typeof v === "string") sp.set(k, v);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") sp.delete(k);
    else sp.set(k, String(v));
  }
  const q = sp.toString();
  return q ? `${path}?${q}` : path;
}

export function Pagination({ path, page, pageSize, total, params }: { path: string; page: number; pageSize: number; total: number; params?: Record<string, string | string[] | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return <p className="mt-3 text-xs text-muted">{total} record{total === 1 ? "" : "s"}</p>;
  return (
    <nav aria-label="Pagination" className="mt-3 flex items-center justify-between text-sm">
      <p className="text-xs text-muted">
        Page {page} of {pages} · {total} records
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-2" href={withParams(path, { page: page - 1 }, params)}>
            <ChevronLeft className="size-4" aria-hidden /> Previous
          </Link>
        ) : null}
        {page < pages ? (
          <Link className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-2" href={withParams(path, { page: page + 1 }, params)}>
            Next <ChevronRight className="size-4" aria-hidden />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}

/** GET-based search/filter bar (works without JavaScript). */
export function FilterBar({ path, params, children, searchPlaceholder = "Search…" }: { path: string; params: Record<string, string | string[] | undefined>; children?: React.ReactNode; searchPlaceholder?: string }) {
  return (
    <form action={path} method="get" role="search" className="mb-4 flex flex-wrap items-end gap-2">
      <label className="sr-only" htmlFor="q">
        Search
      </label>
      <input
        id="q"
        name="q"
        type="search"
        defaultValue={typeof params.q === "string" ? params.q : ""}
        placeholder={searchPlaceholder}
        className="h-9 w-full min-w-[200px] flex-1 rounded-lg border border-border-strong bg-surface px-3 text-sm sm:max-w-xs"
      />
      {children}
      <button type="submit" className="h-9 rounded-lg bg-surface-3 px-3 text-sm font-medium hover:bg-border">
        Apply
      </button>
      {Object.keys(params).some((k) => k !== "page" && params[k]) ? (
        <Link href={path} className="h-9 px-2 text-sm leading-9 text-muted hover:text-fg">
          Clear
        </Link>
      ) : null}
    </form>
  );
}

export function FilterSelect({ name, value, options, label }: { name: string; value?: string; options: { value: string; label: string }[]; label: string }) {
  return (
    <label className="text-xs text-muted">
      <span className="sr-only">{label}</span>
      <select name={name} defaultValue={value ?? ""} aria-label={label} className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg">
        <option value="">{label}: all</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Tabs({ tabs, active, className }: { tabs: { key: string; label: React.ReactNode; href: string; count?: number }[]; active: string; className?: string }) {
  return (
    <nav className={cn("mb-4 flex gap-1 overflow-x-auto border-b border-border scroll-thin", className)} aria-label="Sections">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", t.key === active ? "border-brand text-fg" : "border-transparent text-muted hover:text-fg")}
        >
          {t.label}
          {t.count !== undefined ? <span className="ml-1.5 rounded-full bg-surface-3 px-1.5 text-xs text-muted">{t.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function pageParam(v: string | string[] | undefined) {
  const n = Number(typeof v === "string" ? v : 1);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
}

export function strParam(v: string | string[] | undefined) {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}
