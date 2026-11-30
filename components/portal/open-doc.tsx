import { buttonClass, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { openDocument } from "@/app/portal/actions";

/** Opens an estimate / invoice / booking / warranty after a server-side ownership check. */
export function OpenDoc({ kind, id, children, variant = "outline", size = "sm", className }: { kind: "estimate" | "invoice" | "booking" | "warranty"; id: string; children: React.ReactNode; variant?: ButtonVariant; size?: ButtonSize; className?: string }) {
  return (
    <form action={openDocument} className="inline">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={buttonClass(variant, size, className)}>
        {children}
      </button>
    </form>
  );
}

export function PortalCard({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-border bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)] ${className ?? ""}`}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <h2 className="text-sm font-bold uppercase tracking-[0.14em]">{title}</h2>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}
