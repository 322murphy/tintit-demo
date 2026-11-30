import { applyBps, allocateProportionally } from "@/lib/money";
import { computeDeposit, type DepositRule } from "./automotive";

/**
 * Residential / commercial flat-glass estimating. Cost-plus model:
 *   cost  = material + labor + equipment + travel + removal
 *   price = (cost + overhead) / (1 − margin), floored at the minimum project charge
 * Glass compatibility is flagged for human review; the engine never decides it.
 */

export type ArchWindow = {
  id?: string;
  building?: string | null;
  floor?: string | null;
  room: string;
  label?: string | null;
  widthIn: number;
  heightIn: number;
  quantity: number;
  glassType: string;
  accessRequirement: "none" | "ladder" | "lift" | "scaffold";
  existingFilm: boolean;
};

export type ArchFilm = {
  id: string;
  name: string;
  technology: string;
  costPerLinearFtCents: number;
  rollWidthsIn: number[];
};

export type ArchRates = {
  laborRateCents: number;
  minutesPerSqft: number;
  removalMinutesPerSqft: number;
  wasteBps: number;
  trimAllowanceIn: number;
  overheadBps: number;
  marginBps: number;
  minimumProjectCents: number;
  travelMiles: number;
  travelPerMileCents: number;
  ladderFeeCents: number;
  liftDayCents: number;
  scaffoldDayCents: number;
  removalMaterialPerSqftCents: number;
  taxRateBps: number;
  deposit: DepositRule;
};

export const REVIEW_GLASS_TYPES: Record<string, string> = {
  dual_pane: "Insulated (dual-pane) glass — confirm film/glass compatibility and thermal-stress guidance.",
  low_e: "Low-E coated glass — confirm manufacturer compatibility before installation.",
  laminated: "Laminated glass — confirm compatibility and edge conditions.",
  tinted: "Factory-tinted glass — thermal-stress review required.",
  wired: "Wired glass — thermal-stress review required.",
  unknown: "Glass type unknown — site inspection required.",
};

export const GLASS_TYPE_LABELS: Record<string, string> = {
  single_clear: "Single-pane clear",
  single_tempered: "Single-pane tempered",
  dual_pane: "Dual-pane (IGU)",
  low_e: "Low-E coated",
  laminated: "Laminated",
  tinted: "Factory tinted",
  wired: "Wired",
  unknown: "Unknown",
};

export type ArchWindowResult = ArchWindow & {
  sqftEach: number;
  sqftTotal: number;
  linearFt: number;
  rollWidthIn: number | null;
  seamRequired: boolean;
  priceCents: number;
};

export type ArchOptionResult = {
  filmId: string;
  filmName: string;
  windows: ArchWindowResult[];
  rooms: { room: string; sqft: number; priceCents: number }[];
  totalSqft: number;
  materialLinearFt: number;
  costs: { materialCents: number; laborCents: number; equipmentCents: number; travelCents: number; removalCents: number; overheadCents: number; totalCostCents: number };
  laborHours: number;
  marginCents: number;
  subtotalCents: number;
  minimumApplied: boolean;
  taxCents: number;
  totalCents: number;
  depositCents: number;
  durationMin: number;
};

export type ArchResult = { options: ArchOptionResult[]; review: { required: boolean; reasons: string[] } };

const round2 = (n: number) => Math.round(n * 100) / 100;

function layoutPane(w: number, h: number, trim: number, widths: number[]) {
  const sorted = [...widths].sort((a, b) => a - b);
  const shortSide = Math.min(w, h) + trim * 2;
  const longSide = Math.max(w, h) + trim * 2;
  const roll = sorted.find((rw) => rw >= shortSide);
  if (roll) return { rollWidthIn: roll, lengthIn: longSide, seam: false };
  const widest = sorted[sorted.length - 1] ?? 60;
  const strips = Math.ceil(shortSide / widest);
  return { rollWidthIn: widest, lengthIn: longSide * strips, seam: true };
}

export function priceArchitectural(windows: ArchWindow[], films: ArchFilm[], rates: ArchRates): ArchResult {
  const reasons = new Set<string>();
  if (windows.length === 0) reasons.add("Add at least one window measurement.");
  for (const w of windows) {
    const note = REVIEW_GLASS_TYPES[w.glassType];
    if (note) reasons.add(note);
    if ((w.widthIn * w.heightIn) / 144 > 100) reasons.add(`${w.room}: panes over 100 sq ft need a thermal-stress review.`);
    if (w.widthIn <= 0 || w.heightIn <= 0 || w.quantity <= 0) reasons.add(`${w.room}: invalid dimensions.`);
  }

  const options = films.map((film): ArchOptionResult => {
    const widths = film.rollWidthsIn.length ? film.rollWidthsIn : [60];
    const results: ArchWindowResult[] = windows.map((w) => {
      const sqftEach = (w.widthIn * w.heightIn) / 144;
      const layout = layoutPane(w.widthIn, w.heightIn, rates.trimAllowanceIn, widths);
      if (layout.seam) reasons.add(`${w.room}${w.label ? ` (${w.label})` : ""}: pane exceeds roll width — seamed install needs approval.`);
      return {
        ...w,
        sqftEach: round2(sqftEach),
        sqftTotal: round2(sqftEach * w.quantity),
        linearFt: round2((layout.lengthIn * w.quantity) / 12),
        rollWidthIn: layout.rollWidthIn,
        seamRequired: layout.seam,
        priceCents: 0,
      };
    });

    const totalSqft = round2(results.reduce((s, r) => s + r.sqftTotal, 0));
    const rawLinear = results.reduce((s, r) => s + r.linearFt, 0);
    const materialLinearFt = round2(rawLinear * (1 + rates.wasteBps / 10000));
    const materialCents = Math.round(materialLinearFt * film.costPerLinearFtCents);

    const removalSqft = results.filter((r) => r.existingFilm).reduce((s, r) => s + r.sqftTotal, 0);
    const laborMinutes = totalSqft * rates.minutesPerSqft + removalSqft * rates.removalMinutesPerSqft;
    const laborHours = round2(laborMinutes / 60);
    const laborCents = Math.round((laborMinutes / 60) * rates.laborRateCents);
    const removalCents = Math.round(removalSqft * rates.removalMaterialPerSqftCents);

    const days = Math.max(1, Math.ceil(laborHours / 8));
    const needs = (a: ArchWindow["accessRequirement"]) => results.some((r) => r.accessRequirement === a);
    const equipmentCents =
      (needs("ladder") ? rates.ladderFeeCents : 0) + (needs("lift") ? rates.liftDayCents * days : 0) + (needs("scaffold") ? rates.scaffoldDayCents * days : 0);
    const travelCents = Math.round(rates.travelMiles * rates.travelPerMileCents) * days;

    const directCost = materialCents + laborCents + equipmentCents + travelCents + removalCents;
    const overheadCents = applyBps(directCost, rates.overheadBps);
    const totalCostCents = directCost + overheadCents;
    const marginFraction = Math.min(rates.marginBps, 9000) / 10000;
    let subtotalCents = Math.round(totalCostCents / (1 - marginFraction));
    let minimumApplied = false;
    if (subtotalCents < rates.minimumProjectCents) {
      subtotalCents = rates.minimumProjectCents;
      minimumApplied = true;
    }

    const shares = allocateProportionally(subtotalCents, results.map((r) => Math.max(1, Math.round(r.sqftTotal * 100))));
    results.forEach((r, i) => (r.priceCents = shares[i]));
    const roomMap = new Map<string, { sqft: number; priceCents: number }>();
    for (const r of results) {
      const cur = roomMap.get(r.room) ?? { sqft: 0, priceCents: 0 };
      cur.sqft = round2(cur.sqft + r.sqftTotal);
      cur.priceCents += r.priceCents;
      roomMap.set(r.room, cur);
    }

    const taxCents = applyBps(subtotalCents, rates.taxRateBps);
    const totalCents = subtotalCents + taxCents;
    return {
      filmId: film.id,
      filmName: film.name,
      windows: results,
      rooms: Array.from(roomMap, ([room, v]) => ({ room, ...v })),
      totalSqft,
      materialLinearFt,
      costs: { materialCents, laborCents, equipmentCents, travelCents, removalCents, overheadCents, totalCostCents },
      laborHours,
      marginCents: subtotalCents - totalCostCents,
      subtotalCents,
      minimumApplied,
      taxCents,
      totalCents,
      depositCents: computeDeposit(totalCents, rates.deposit),
      durationMin: Math.round(laborMinutes),
    };
  });

  return { options, review: { required: reasons.size > 0, reasons: Array.from(reasons) } };
}
