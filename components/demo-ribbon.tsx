export function isDemoMode() {
  return process.env.DEMO_MODE === "true";
}

/** Visible on every surface while running with sample data. */
export function DemoRibbon({ variant = "admin" }: { variant?: "admin" | "site" }) {
  if (!isDemoMode()) return null;
  return (
    <div role="note" className={variant === "site" ? "bg-brand px-4 py-1.5 text-center text-xs font-semibold text-brand-ink" : "bg-brand px-4 py-1 text-center text-[11px] font-semibold text-brand-ink"}>
      Demo environment — all customers, prices, reviews and business details are sample data. Online payments run in a no-charge sandbox.
    </div>
  );
}
