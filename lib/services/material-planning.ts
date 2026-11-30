/**
 * Material planning for flat glass. Pure: no database access, so it can be unit
 * tested and reused by estimating screens. Layout follows the same rule as the
 * architectural pricing engine: run the film along the long side using the
 * narrowest roll that covers the short side plus trim; panes wider than the
 * widest roll are seamed into strips.
 */

export type PlanWindow = { label: string; widthIn: number; heightIn: number; quantity: number };
export type PlanFilm = { name: string; rollWidthsIn: number[]; costPerLinearFtCents: number };
export type PlanOptions = { wasteBps: number; trimAllowanceIn: number };

export type PlanLine = PlanWindow & {
  rollWidthIn: number;
  strips: number;
  seams: number;
  cutLengthIn: number;
  linearFt: number;
  glassSqft: number;
  filmSqft: number;
};

export type PlanResult = {
  lines: PlanLine[];
  byRollWidth: { rollWidthIn: number; linearFt: number }[];
  glassSqft: number;
  filmSqft: number;
  linearFtBeforeWaste: number;
  linearFtWithWaste: number;
  seams: number;
  layoutEfficiencyPct: number;
  estimatedCostCents: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function layoutPane(widthIn: number, heightIn: number, trimIn: number, rollWidthsIn: number[]) {
  const widths = [...rollWidthsIn].filter((w) => w > 0).sort((a, b) => a - b);
  const usable = widths.length ? widths : [60];
  const shortSide = Math.min(widthIn, heightIn) + trimIn * 2;
  const longSide = Math.max(widthIn, heightIn) + trimIn * 2;
  const fit = usable.find((w) => w >= shortSide);
  if (fit) return { rollWidthIn: fit, strips: 1, cutLengthIn: longSide };
  const widest = usable[usable.length - 1];
  const strips = Math.ceil(shortSide / widest);
  return { rollWidthIn: widest, strips, cutLengthIn: longSide };
}

export function planMaterial(windows: PlanWindow[], film: PlanFilm, opts: PlanOptions): PlanResult {
  const lines: PlanLine[] = windows
    .filter((w) => w.widthIn > 0 && w.heightIn > 0 && w.quantity > 0)
    .map((w) => {
      const l = layoutPane(w.widthIn, w.heightIn, opts.trimAllowanceIn, film.rollWidthsIn);
      const linearIn = l.cutLengthIn * l.strips * w.quantity;
      return {
        ...w,
        rollWidthIn: l.rollWidthIn,
        strips: l.strips,
        seams: (l.strips - 1) * w.quantity,
        cutLengthIn: round2(l.cutLengthIn),
        linearFt: round2(linearIn / 12),
        glassSqft: round2(((w.widthIn * w.heightIn) / 144) * w.quantity),
        filmSqft: round2((linearIn * l.rollWidthIn) / 144),
      };
    });

  const widthMap = new Map<number, number>();
  for (const l of lines) widthMap.set(l.rollWidthIn, (widthMap.get(l.rollWidthIn) ?? 0) + l.linearFt);
  const glassSqft = round2(lines.reduce((s, l) => s + l.glassSqft, 0));
  const filmSqft = round2(lines.reduce((s, l) => s + l.filmSqft, 0));
  const linearFtBeforeWaste = round2(lines.reduce((s, l) => s + l.linearFt, 0));
  const linearFtWithWaste = round2(linearFtBeforeWaste * (1 + opts.wasteBps / 10000));
  const filmSqftWithWaste = filmSqft * (1 + opts.wasteBps / 10000);
  return {
    lines,
    byRollWidth: Array.from(widthMap, ([rollWidthIn, linearFt]) => ({ rollWidthIn, linearFt: round2(linearFt) })).sort((a, b) => a.rollWidthIn - b.rollWidthIn),
    glassSqft,
    filmSqft: round2(filmSqftWithWaste),
    linearFtBeforeWaste,
    linearFtWithWaste,
    seams: lines.reduce((s, l) => s + l.seams, 0),
    layoutEfficiencyPct: filmSqftWithWaste > 0 ? round2((glassSqft / filmSqftWithWaste) * 100) : 0,
    estimatedCostCents: Math.round(linearFtWithWaste * film.costPerLinearFtCents),
  };
}
