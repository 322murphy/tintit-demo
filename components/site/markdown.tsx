import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Renders a small, safe markdown subset as React elements (never raw HTML):
 * paragraphs, ## / ### headings, "-" lists, **bold** and [links](/path).
 */

type Block = { kind: "p"; text: string } | { kind: "h"; level: 2 | 3; text: string } | { kind: "ul"; items: string[] };

export function parseBlocks(src: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join(" ") });
    para = [];
    if (list) blocks.push({ kind: "ul", items: list });
    list = null;
  };
  for (const raw of src.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "h", level: heading[1].length >= 3 ? 3 : 2, text: heading[2] });
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (item) {
      if (para.length) {
        blocks.push({ kind: "p", text: para.join(" ") });
        para = [];
      }
      (list ??= []).push(item[1]);
      continue;
    }
    if (list) {
      blocks.push({ kind: "ul", items: list });
      list = null;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

function safeHref(href: string) {
  if (/^(https?:\/\/|mailto:|tel:)/i.test(href)) return href;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  if (href.startsWith("#")) return href;
  return null;
}

export function Inline({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) {
      out.push(
        <strong key={k++} className="font-semibold text-fg">
          {m[1]}
        </strong>,
      );
    } else {
      const href = safeHref(m[3]);
      if (!href) out.push(m[2]);
      else if (href.startsWith("/") || href.startsWith("#"))
        out.push(
          <Link key={k++} href={href} className="font-medium text-fg underline decoration-brand/70 underline-offset-4 hover:decoration-brand">
            {m[2]}
          </Link>,
        );
      else
        out.push(
          <a key={k++} href={href} className="font-medium text-fg underline decoration-brand/70 underline-offset-4 hover:decoration-brand" {...(/^https?:/i.test(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
            {m[2]}
          </a>,
        );
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export function Markdown({ source, headingOffset = 0, className }: { source: string; headingOffset?: 0 | 1; className?: string }) {
  const blocks = parseBlocks(source);
  return (
    <div className={cn("space-y-5 text-base leading-[1.75] text-muted sm:text-[17px]", className)}>
      {blocks.map((b, i) => {
        if (b.kind === "h") {
          const level = Math.min(4, b.level + headingOffset);
          const cls = level <= 2 ? "pt-6 font-display text-3xl font-bold uppercase leading-none tracking-tight text-fg sm:text-4xl" : "pt-4 font-display text-2xl font-semibold uppercase leading-tight tracking-tight text-fg";
          const Tag = (`h${level}` as "h2" | "h3" | "h4");
          return (
            <Tag key={i} className={cls}>
              <Inline text={b.text} />
            </Tag>
          );
        }
        if (b.kind === "ul")
          return (
            <ul key={i} className="space-y-2.5">
              {b.items.map((it, j) => (
                <li key={j} className="relative pl-6">
                  <span aria-hidden className="absolute left-0 top-[0.7em] size-1.5 bg-brand" />
                  <Inline text={it} />
                </li>
              ))}
            </ul>
          );
        return (
          <p key={i}>
            <Inline text={b.text} />
          </p>
        );
      })}
    </div>
  );
}
