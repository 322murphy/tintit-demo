/** All money is integer cents. Rates are basis points (10000 = 100%). */

export function formatCents(cents: number | null | undefined, opts: { currency?: string; showZero?: boolean; compact?: boolean } = {}) {
  const value = cents ?? 0;
  if (!value && opts.showZero === false) return "—";
  const fmt = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: opts.currency ?? "USD",
    notation: opts.compact ? "compact" : "standard",
    maximumFractionDigits: opts.compact ? 1 : 2,
    minimumFractionDigits: opts.compact ? 0 : 2,
  });
  return fmt.format(value / 100);
}

/** Parses "1,234.56" / "$1234" / "12" into integer cents without float drift. */
export function dollarsToCents(input: string | number | null | undefined): number {
  if (input === null || input === undefined || input === "") return 0;
  if (typeof input === "number") return Math.round(input * 100);
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!/^-?\d*(\.\d{0,2})?$/.test(cleaned)) throw new Error(`Invalid amount: ${input}`);
  const negative = cleaned.startsWith("-");
  const [whole = "0", frac = ""] = cleaned.replace("-", "").split(".");
  const cents = Number(whole || "0") * 100 + Number(frac.padEnd(2, "0") || "0");
  return negative ? -cents : cents;
}

export function centsToDollarsString(cents: number) {
  return (cents / 100).toFixed(2);
}

/** Applies a basis-point rate with round-half-up on integer cents. */
export function applyBps(cents: number, bps: number) {
  return Math.round((cents * bps) / 10000);
}

export function sumCents(values: Array<number | null | undefined>) {
  return values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
}

/**
 * Splits a tax/discount amount across lines proportionally so the parts add up
 * exactly to the total (largest-remainder method).
 */
export function allocateProportionally(total: number, weights: number[]): number[] {
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / weightSum);
  const floored = raw.map(Math.floor);
  let remainder = total - floored.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floored[i] += 1;
    remainder -= 1;
  }
  return floored;
}

export function percentLabel(bps: number) {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
}
