import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/* Shared building blocks for the public site. Server-safe (no hooks). */

export function Container({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("mx-auto w-full max-w-7xl px-5 sm:px-8", className)} {...props}>
      {children}
    </div>
  );
}

export function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.28em] text-muted", className)}>
      <span aria-hidden className="h-px w-8 bg-brand" />
      {children}
    </p>
  );
}

/** Splits a display title so a few words can carry the brushed-chrome treatment. */
export function splitHighlight(title: string, highlight?: string | null): [string, string] {
  if (highlight && title.includes(highlight)) {
    const i = title.lastIndexOf(highlight);
    return [title.slice(0, i), title.slice(i)];
  }
  const sentences = title.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > 1) return [sentences.slice(0, -1).join(" ") + " ", sentences[sentences.length - 1]];
  const clauses = title.split(/(?<=,)\s+/);
  if (clauses.length > 1) return [clauses.slice(0, -1).join(" ") + " ", clauses[clauses.length - 1]];
  const words = title.split(/\s+/);
  if (words.length > 1) return [words.slice(0, -1).join(" ") + " ", words[words.length - 1]];
  return [title, ""];
}

export function DisplayTitle({
  as: Tag = "h2",
  title,
  highlight,
  chrome = true,
  className,
  id,
}: {
  as?: "h1" | "h2" | "h3";
  title: string;
  highlight?: string | null;
  chrome?: boolean;
  className?: string;
  id?: string;
}) {
  const [lead, tail] = chrome ? splitHighlight(title, highlight) : [title, ""];
  return (
    <Tag id={id} className={cn("font-display font-bold uppercase leading-[0.92] tracking-tight text-balance text-fg", className)}>
      {lead}
      {tail ? <span className="text-chrome">{tail}</span> : null}
    </Tag>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  body,
  align = "left",
  className,
  id,
  action,
}: {
  eyebrow?: string | null;
  title?: string | null;
  body?: string | null;
  align?: "left" | "center";
  className?: string;
  id?: string;
  action?: React.ReactNode;
}) {
  if (!eyebrow && !title && !body) return null;
  return (
    <div className={cn("mb-12 flex flex-wrap items-end justify-between gap-6 sm:mb-16", align === "center" && "flex-col items-center text-center", className)}>
      <div className={cn("max-w-3xl", align === "center" && "flex flex-col items-center")}>
        {eyebrow ? <Eyebrow className="mb-5">{eyebrow}</Eyebrow> : null}
        {title ? <DisplayTitle id={id} title={title} chrome={false} className="text-[2.5rem] sm:text-5xl lg:text-6xl" /> : null}
        {body ? <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">{body}</p> : null}
      </div>
      {action}
    </div>
  );
}

const ctaBase =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-sm px-6 font-display text-[15px] font-semibold uppercase tracking-[0.12em] transition-[background-color,border-color,color,filter] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 select-none";

export const ctaClass = {
  primary: cn(ctaBase, "bg-brand text-brand-ink hover:brightness-110"),
  secondary: cn(ctaBase, "border border-white/25 bg-white/[0.04] text-fg backdrop-blur-sm hover:border-white/60 hover:bg-white/[0.08]"),
  dark: cn(ctaBase, "bg-bg text-fg hover:bg-surface-2"),
};

export function Cta({ href, variant = "primary", children, className, arrow, ...rest }: { href: string; variant?: keyof typeof ctaClass; children: React.ReactNode; className?: string; arrow?: boolean } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  const inner = (
    <>
      {children}
      {arrow ? <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden /> : null}
    </>
  );
  if (/^(https?:|tel:|mailto:)/.test(href))
    return (
      <a href={href} className={cn(ctaClass[variant], className)} {...rest}>
        {inner}
      </a>
    );
  return (
    <Link href={href} className={cn(ctaClass[variant], className)} {...rest}>
      {inner}
    </Link>
  );
}

export function TextLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("group inline-flex min-h-11 items-center gap-2 text-sm font-semibold uppercase tracking-[0.14em] text-fg", className)}>
      <span className="border-b border-brand/70 pb-0.5 transition-colors group-hover:border-brand">{children}</span>
      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

export function SampleTag({ children = "Sample", className }: { children?: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-sm border border-warning/40 bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-warning backdrop-blur", className)}>
      {children}
    </span>
  );
}

export function Breadcrumbs({ items, className }: { items: { label: string; href?: string }[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={cn("text-xs text-muted", className)}>
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((b, i) => (
          <li key={`${b.label}-${i}`} className="flex items-center gap-1.5">
            {i > 0 ? <ChevronRight className="size-3 text-faint" aria-hidden /> : null}
            {b.href ? (
              <Link href={b.href} className="uppercase tracking-[0.16em] hover:text-fg">
                {b.label}
              </Link>
            ) : (
              <span aria-current="page" className="uppercase tracking-[0.16em] text-fg/80">
                {b.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Compact hero for dedicated (non-CMS) pages. */
export function PageHero({
  eyebrow,
  title,
  highlight,
  body,
  image,
  breadcrumbs,
  children,
}: {
  eyebrow?: string;
  title: string;
  highlight?: string;
  body?: React.ReactNode;
  image?: string | null;
  breadcrumbs?: { label: string; href?: string }[];
  children?: React.ReactNode;
}) {
  return (
    <section className="relative isolate overflow-hidden border-b border-border bg-bg">
      {image ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt="" width={1920} height={1080} fetchPriority="high" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-45" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-bg via-bg/85 to-bg/40" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-bg via-transparent to-bg/60" />
        </>
      ) : (
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(245,196,0,0.07),transparent_55%)]" />
      )}
      <Container className="pb-14 pt-12 sm:pb-20 sm:pt-16">
        {breadcrumbs ? <Breadcrumbs items={breadcrumbs} className="mb-10" /> : null}
        <div className="animate-rise max-w-4xl">
          {eyebrow ? <Eyebrow className="mb-6">{eyebrow}</Eyebrow> : null}
          <DisplayTitle as="h1" title={title} highlight={highlight} className="text-[2.75rem] sm:text-6xl lg:text-7xl" />
          {body ? <div className="mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">{body}</div> : null}
        </div>
        {children ? <div className="mt-10">{children}</div> : null}
      </Container>
    </section>
  );
}

export function Stars({ rating, className }: { rating: number; className?: string }) {
  const r = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-brand", className)} role="img" aria-label={`${r} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, i) => (
        <svg key={i} viewBox="0 0 20 20" className={cn("size-3.5", i < r ? "fill-current" : "fill-white/15")} aria-hidden>
          <path d="M10 1.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L10 14.9l-5.25 2.7 1-5.8L1.5 7.7l5.9-.9L10 1.5z" />
        </svg>
      ))}
    </span>
  );
}
