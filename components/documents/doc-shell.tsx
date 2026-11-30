 
import Link from "next/link";
import { ArrowLeft, Link2Off, Mail, Phone } from "lucide-react";
import { DemoRibbon } from "@/components/demo-ribbon";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PrintButton } from "./print-button";

export type DocCompany = { name: string; phone: string; email: string; website: string; logoUrl: string };

const exact = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" } as React.CSSProperties;

/** Neutral page background + white paper document with the logo on a black band. */
export function DocPage({ children, toolbar, back }: { children: React.ReactNode; toolbar?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="min-h-screen bg-[#e6e6e1] pb-28 text-fg sm:pb-16 print:bg-white print:pb-0">
      <div className="no-print">
        <DemoRibbon />
      </div>
      <div className="no-print mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-6">
        <Link href={back?.href ?? "/"} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg">
          <ArrowLeft className="size-4" aria-hidden /> {back?.label ?? "Back to website"}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          <PrintButton />
        </div>
      </div>
      <div className="mx-auto max-w-4xl px-2 sm:px-6 print:max-w-none print:px-0">{children}</div>
    </div>
  );
}

export function Paper({ company, children, className, docLabel }: { company: DocCompany; children: React.ReactNode; className?: string; docLabel?: string }) {
  return (
    <article className={cn("print-doc overflow-hidden rounded-2xl bg-white text-[#121214] shadow-[0_10px_40px_rgba(0,0,0,0.12)] ring-1 ring-black/5", className)}>
      <header className="flex flex-wrap items-center justify-between gap-4 bg-[#0a0a0b] px-5 py-5 sm:px-8" style={exact}>
        <img src={company.logoUrl} alt={company.name} className="h-9 w-auto sm:h-11" />
        <div className="text-right text-xs leading-relaxed text-white/75">
          {docLabel ? <p className="font-display text-base font-bold uppercase tracking-[0.18em] text-[#f5c400]">{docLabel}</p> : null}
          {company.phone ? <p>{company.phone}</p> : null}
          {company.email ? <p>{company.email}</p> : null}
        </div>
      </header>
      <div className="h-1.5 bg-brand" style={exact} />
      <div className="px-5 py-6 sm:px-10 sm:py-9">{children}</div>
      <footer className="border-t border-black/10 px-5 py-4 text-center text-[11px] text-black/50 sm:px-10">
        {company.name}
        {company.website ? ` · ${company.website.replace(/^https?:\/\//, "")}` : ""}
        {company.phone ? ` · ${company.phone}` : ""}
      </footer>
    </article>
  );
}

export function MetaGrid({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-black/45">{i.label}</dt>
          <dd className="mt-0.5 break-words font-medium">{i.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Banner({ tone, title, children, action }: { tone: "success" | "warning" | "info" | "danger" | "brand"; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  const cls = {
    success: "border-green-600/25 bg-green-50 text-green-900",
    warning: "border-amber-500/30 bg-amber-50 text-amber-900",
    info: "border-blue-600/20 bg-blue-50 text-blue-900",
    danger: "border-red-600/25 bg-red-50 text-red-900",
    brand: "border-[#f5c400]/60 bg-[#fff8d6] text-[#3d3200]",
  }[tone];
  return (
    <div role="status" className={cn("flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between", cls)}>
      <div>
        <p className="font-semibold">{title}</p>
        {children ? <div className="mt-0.5 text-sm opacity-90">{children}</div> : null}
      </div>
      {action ? <div className="no-print shrink-0">{action}</div> : null}
    </div>
  );
}

export function InvalidLink({ company, what }: { company: DocCompany; what: string }) {
  return (
    <DocPage>
      <Paper company={company}>
        <div className="mx-auto max-w-md py-6 text-center">
          <Link2Off className="mx-auto size-10 text-black/40" aria-hidden />
          <h1 className="mt-4 font-display text-2xl font-bold uppercase">This link has expired</h1>
          <p className="mt-2 text-sm text-black/60">For your security, {what} links expire after a while or when a newer link is sent. Contact us and we&apos;ll send a fresh one — or sign in to your customer portal.</p>
          <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row">
            {company.phone ? (
              <a href={`tel:${company.phone.replace(/[^\d+]/g, "")}`} className={buttonClass("primary", "md")}>
                <Phone className="size-4" aria-hidden /> Call {company.phone}
              </a>
            ) : null}
            {company.email ? (
              <a href={`mailto:${company.email}`} className={buttonClass("outline", "md")}>
                <Mail className="size-4" aria-hidden /> Email us
              </a>
            ) : null}
            <Link href="/portal/login" className={buttonClass("ghost", "md")}>
              Customer portal
            </Link>
          </div>
        </div>
      </Paper>
    </DocPage>
  );
}

export function TotalsTable({ rows }: { rows: { label: string; value: string; strong?: boolean; tone?: "success" | "muted" }[] }) {
  return (
    <dl className="ml-auto w-full max-w-xs space-y-1.5 text-sm">
      {rows.map((r) => (
        <div key={r.label} className={cn("flex justify-between gap-4", r.strong && "border-t border-black/15 pt-2 text-base font-bold", r.tone === "success" && "text-green-700", r.tone === "muted" && "text-black/55")}>
          <dt>{r.label}</dt>
          <dd className="tabular">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
