import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container, Cta, Eyebrow } from "./ui";

/** Branded 404 body, used inside the site layout and by the root not-found page. */
export function NotFoundView({ links = [] }: { links?: { label: string; href: string }[] }) {
  return (
    <section className="relative isolate overflow-hidden py-28 sm:py-40">
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(245,196,0,0.08),transparent_70%)]" />
      <span aria-hidden className="pointer-events-none absolute -right-10 top-10 -z-10 select-none font-display text-[16rem] font-bold leading-none text-transparent [-webkit-text-stroke:1px_rgba(255,255,255,0.06)] sm:text-[24rem]">
        404
      </span>
      <Container className="max-w-3xl">
        <Eyebrow className="mb-6">Error 404</Eyebrow>
        <h1 className="font-display text-[3rem] font-bold uppercase leading-[0.92] tracking-tight text-fg sm:text-7xl">
          This page went <span className="text-chrome">dark</span>
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted">The page you&apos;re looking for has moved or doesn&apos;t exist. Try one of these instead.</p>
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <Cta href="/quote" arrow>
            Get an instant quote
          </Cta>
          <Cta href="/" variant="secondary">
            Back to home
          </Cta>
        </div>
        {links.length ? (
          <ul className="mt-14 grid gap-x-8 border-t border-border sm:grid-cols-2">
            {links.map((l) => (
              <li key={l.href} className="border-b border-border">
                <Link href={l.href} className="group flex min-h-14 items-center justify-between text-sm uppercase tracking-[0.14em] text-fg/80 hover:text-fg">
                  {l.label}
                  <ArrowRight className="size-4 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-brand" strokeWidth={1.75} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </Container>
    </section>
  );
}

export const NOT_FOUND_LINKS = [
  { label: "Films", href: "/films" },
  { label: "Pricing", href: "/pricing" },
  { label: "Gallery", href: "/gallery" },
  { label: "Contact", href: "/contact" },
];
