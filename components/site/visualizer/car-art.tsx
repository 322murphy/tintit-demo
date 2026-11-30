import type { CoverageKey } from "@/lib/catalog/coverage";
import { BODIES, tintColor, tintOpacity, type BodyKey, type FrontParams, type GlassPart, type ViewKey } from "./bodies";

/**
 * Renders a vehicle view as SVG. Hook-free so it works in server components
 * (homepage teaser) and inside the interactive client visualizer.
 */

export type CarArtProps = {
  body: BodyKey;
  view: ViewKey;
  paint: string;
  vlt: number;
  technology?: string | null;
  coverage: CoverageKey[];
  idPrefix: string;
  showTint?: boolean;
  hover?: CoverageKey | null;
  onToggle?: (c: CoverageKey) => void;
  onHover?: (c: CoverageKey | null) => void;
  className?: string;
};

function isLight(hex: string) {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

function frontGlass(p: FrontParams, rear: boolean): GlassPart[] {
  const c = 300;
  if (rear && p.cabWindow) {
    const w = p.roofHalf - 46;
    const top = p.roofY + 24;
    const bot = p.roofY + 74;
    return [
      { id: "rear_windshield", label: "Rear window (cab)", coverage: "rear_windshield", d: `M${c - w} ${top + 6}Q${c} ${top - 2} ${c + w} ${top + 6}L${c + w - 4} ${bot}L${c - w + 4} ${bot}Z` },
      { id: "side_l", label: "Rear door glass", coverage: "rear_sides", d: `M${c - p.roofHalf - 1} ${p.roofY + 16}L${c - p.roofHalf + 6} ${p.roofY + 16}L${c - p.roofHalf + 2} ${bot + 6}L${c - p.roofHalf - 6} ${bot + 6}Z` },
      { id: "side_r", label: "Rear door glass", coverage: "rear_sides", d: `M${c + p.roofHalf + 1} ${p.roofY + 16}L${c + p.roofHalf - 6} ${p.roofY + 16}L${c + p.roofHalf - 2} ${bot + 6}L${c + p.roofHalf + 6} ${bot + 6}Z` },
    ];
  }
  const main: CoverageKey = rear ? "rear_windshield" : "windshield";
  const side: CoverageKey = rear ? "rear_sides" : "front_two";
  const inset = rear ? 18 : 10;
  return [
    {
      id: main,
      label: rear ? "Rear windshield" : "Windshield",
      coverage: main,
      d: `M${c - p.roofHalf + inset} ${p.roofY + 16}Q${c} ${p.roofY + 6} ${c + p.roofHalf - inset} ${p.roofY + 16}L${c + p.beltHalf - 16} ${p.beltY - 6}Q${c} ${p.beltY + 2} ${c - p.beltHalf + 16} ${p.beltY - 6}Z`,
    },
    { id: "side_l", label: rear ? "Rear side glass" : "Front door glass", coverage: side, d: `M${c - p.roofHalf - 2} ${p.roofY + 14}L${c - p.roofHalf + 5} ${p.roofY + 15}L${c - p.beltHalf + 4} ${p.beltY - 4}L${c - p.beltHalf - 6} ${p.beltY - 3}Z` },
    { id: "side_r", label: rear ? "Rear side glass" : "Front door glass", coverage: side, d: `M${c + p.roofHalf + 2} ${p.roofY + 14}L${c + p.roofHalf - 5} ${p.roofY + 15}L${c + p.beltHalf - 4} ${p.beltY - 4}L${c + p.beltHalf + 6} ${p.beltY - 3}Z` },
  ];
}

function frontBody(p: FrontParams, rear: boolean) {
  const c = 300;
  const { roofY: ry, roofHalf: rh, beltY: by, beltHalf: bh, shoulderHalf: sh, bottom: b } = p;
  if (rear && p.cabWindow) {
    return `M${c - rh - 8} ${ry + 8}Q${c} ${ry - 12} ${c + rh + 8} ${ry + 8}L${c + rh + 12} ${by - 8}L${c + sh} ${by - 4}L${c + sh + 2} ${b - 22}Q${c + sh} ${b} ${c + sh - 28} ${b}L${c - sh + 28} ${b}Q${c - sh} ${b} ${c - sh - 2} ${b - 22}L${c - sh} ${by - 4}L${c - rh - 12} ${by - 8}Z`;
  }
  return `M${c - rh - 8} ${ry + 8}Q${c} ${ry - 12} ${c + rh + 8} ${ry + 8}L${c + bh + 10} ${by}C${c + sh} ${by + 6} ${c + sh + 4} ${by + 28} ${c + sh + 2} ${by + 58}L${c + sh - 2} ${b - 22}Q${c + sh - 4} ${b} ${c + sh - 30} ${b}L${c - sh + 30} ${b}Q${c - sh + 4} ${b} ${c - sh + 2} ${b - 22}L${c - sh - 2} ${by + 58}C${c - sh - 4} ${by + 28} ${c - sh} ${by + 6} ${c - bh - 10} ${by}Z`;
}

export function CarArt({ body, view, paint, vlt, technology, coverage, idPrefix, showTint = true, hover, onToggle, onHover, className }: CarArtProps) {
  const def = BODIES[body];
  const id = (s: string) => `${idPrefix}-${s}`;
  const light = isLight(paint);
  const tintFill = tintColor(technology);
  const opacity = tintOpacity(vlt);
  const isSide = view === "side";
  const W = isSide ? 1000 : 600;
  const rear = view === "rear";
  const p = view === "front" ? def.front : def.rear;
  const side = def.side;
  const glass: GlassPart[] = isSide ? side.glass : frontGlass(p, rear);
  const bodyPath = isSide ? side.body : frontBody(p, rear);
  const tx = isSide ? side.tx : 0;
  const lineColor = light ? "rgba(0,0,0,0.28)" : "rgba(0,0,0,0.55)";
  const tinted = (c: CoverageKey) => showTint && coverage.includes(c);

  return (
    <svg viewBox={`0 0 ${W} 400`} className={className ?? "h-auto w-full"} role="img" aria-label={`${def.label} ${view} view${showTint && coverage.length ? ` with ${vlt}% tint` : ""}`}>
      <defs>
        <linearGradient id={id("shade")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={light ? 0.35 : 0.22} />
          <stop offset="0.38" stopColor="#fff" stopOpacity="0.04" />
          <stop offset="0.56" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity={light ? 0.35 : 0.6} />
        </linearGradient>
        <linearGradient id={id("sheen")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.45" stopColor="#fff" stopOpacity={light ? 0.18 : 0.1} />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id("glass")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5a636e" />
          <stop offset="0.55" stopColor="#2b3138" />
          <stop offset="1" stopColor="#1c2026" />
        </linearGradient>
        <linearGradient id={id("glare")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.32" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="0.36" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.62" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.63" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="0.72" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={id("rim")} cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#eceef1" />
          <stop offset="0.6" stopColor="#9a9ea6" />
          <stop offset="1" stopColor="#4a4e55" />
        </radialGradient>
        <radialGradient id={id("floor")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#000" stopOpacity="0.85" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <clipPath id={id("glassclip")}>
          {glass.map((g) => (
            <path key={g.id} d={g.d} />
          ))}
        </clipPath>
        <clipPath id={id("bodyclip")}>
          <path d={bodyPath} />
        </clipPath>
      </defs>

      <g transform={tx ? `translate(${tx} 0)` : undefined}>
        {/* floor shadow */}
        {isSide ? <ellipse cx={500 - tx} cy={side.wheels[0][1] + side.tire + 2} rx="470" ry="22" fill={`url(#${id("floor")})`} /> : <ellipse cx="300" cy={p.bottom + 30} rx={p.shoulderHalf + 40} ry="18" fill={`url(#${id("floor")})`} />}

        {/* tires behind body in front/rear views */}
        {!isSide ? (
          <>
            <rect x={300 - p.shoulderHalf + 10} y={p.bottom - 26} width="54" height="56" rx="9" fill="#09090a" />
            <rect x={300 + p.shoulderHalf - 64} y={p.bottom - 26} width="54" height="56" rx="9" fill="#09090a" />
          </>
        ) : null}

        {/* body */}
        <path d={bodyPath} fill={paint} />
        <path d={bodyPath} fill={`url(#${id("shade")})`} />
        <path d={bodyPath} fill={`url(#${id("sheen")})`} />

        {isSide ? (
          <>
            <path d={side.sill} fill="#000" opacity={light ? 0.35 : 0.5} />
            {side.lines.map((d, i) => (
              <path key={i} d={d} fill="none" stroke={lineColor} strokeWidth="1.6" strokeLinecap="round" />
            ))}
            {(side.extras ?? []).map((d, i) => (
              <path key={`x${i}`} d={d} fill={d.endsWith("Z") ? "#0d0e10" : "none"} stroke="#0d0e10" strokeWidth={d.endsWith("Z") ? 0 : 7} strokeLinecap="round" opacity="0.9" />
            ))}
            <path d="M70 240C300 228 600 220 950 212" fill="none" stroke="#fff" strokeOpacity={light ? 0.5 : 0.18} strokeWidth="1.2" clipPath={`url(#${id("bodyclip")})`} />
          </>
        ) : (
          <FrontDetails p={p} rear={rear} light={light} paint={paint} />
        )}

        {/* glass */}
        {glass.map((g) => (
          <path key={`g-${g.id}`} d={g.d} fill={`url(#${id("glass")})`} />
        ))}
        {isSide ? (
          <g clipPath={`url(#${id("glassclip")})`} fill="#0b0c0e" opacity="0.85">
            {side.interior.map((d, i) => (i === side.interior.length - 1 && !d.endsWith("Z") ? <path key={i} d={d} fill="none" stroke="#0b0c0e" strokeWidth="6" strokeLinecap="round" /> : <path key={i} d={d} />))}
          </g>
        ) : (
          <g clipPath={`url(#${id("glassclip")})`} fill="#0b0c0e" opacity="0.8">
            <rect x={rear ? 230 : 236} y={p.beltY - 52} width="40" height="46" rx="10" />
            <rect x={rear ? 330 : 324} y={p.beltY - 52} width="40" height="46" rx="10" />
          </g>
        )}
        {glass.map((g) =>
          tinted(g.coverage) ? <path key={`t-${g.id}`} d={g.d} fill={tintFill} fillOpacity={opacity} style={{ transition: "fill-opacity 300ms ease" }} /> : null,
        )}
        <g clipPath={`url(#${id("glassclip")})`}>
          <rect x="0" y="0" width={W} height="400" fill={`url(#${id("glare")})`} opacity={tinted(glass[0]?.coverage) ? 0.9 : 0.7} />
        </g>
        {glass.map((g) => (
          <path key={`o-${g.id}`} d={g.d} fill="none" stroke={hover === g.coverage ? "var(--brand, #F5C400)" : "rgba(0,0,0,0.65)"} strokeWidth={hover === g.coverage ? 2.5 : 1.2} strokeLinejoin="round" />
        ))}

        {isSide ? (
          <>
            {side.trim.map((d, i) => (
              <path key={i} d={d} fill="#0c0d0f" />
            ))}
            <path d={side.headlight} fill="#e9eef5" opacity="0.92" />
            <path d={side.headlight} fill="none" stroke="#000" strokeOpacity="0.6" />
            <path d={side.taillight} fill="#9c1016" />
            <path d={side.taillight} fill="none" stroke="#000" strokeOpacity="0.5" />
            <path d={side.mirror} fill={paint} />
            <path d={side.mirror} fill="#000" opacity="0.25" />
            {side.handles.map(([x, y], i) => (
              <rect key={i} x={x} y={y} width="28" height="5" rx="2.5" fill="#000" opacity={light ? 0.35 : 0.6} />
            ))}
            {side.wheels.map(([cx, cy], i) => (
              <Wheel key={i} cx={cx} cy={cy} r={side.tire} rimId={id("rim")} />
            ))}
          </>
        ) : null}

        {onToggle
          ? glass.map((g) => (
              <path
                key={`h-${g.id}`}
                d={g.d}
                fill="transparent"
                stroke="transparent"
                strokeWidth="14"
                className="cursor-pointer"
                onClick={() => onToggle(g.coverage)}
                onMouseEnter={() => onHover?.(g.coverage)}
                onMouseLeave={() => onHover?.(null)}
              >
                <title>{g.label}</title>
              </path>
            ))
          : null}
      </g>
    </svg>
  );
}

function Wheel({ cx, cy, r, rimId }: { cx: number; cy: number; r: number; rimId: string }) {
  const rim = r * 0.74;
  const spokes = Array.from({ length: 5 }, (_, i) => i * 72);
  const pt = (deg: number, rad: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(cx + Math.cos(a) * rad).toFixed(1)} ${(cy + Math.sin(a) * rad).toFixed(1)}`;
  };
  return (
    <g>
      <circle cx={cx} cy={cy} r={r + 7} fill="#050506" />
      <circle cx={cx} cy={cy} r={r} fill="#0c0c0e" />
      <circle cx={cx} cy={cy} r={r - 3} fill="none" stroke="#1c1d20" strokeWidth="1.5" />
      <circle cx={cx} cy={cy} r={rim} fill="#141518" />
      {spokes.map((a) => (
        <path key={a} d={`M${pt(a - 9, 9)}L${pt(a - 6, rim - 2)}L${pt(a - 1, rim - 2)}L${pt(a - 2, 9)}ZM${pt(a + 2, 9)}L${pt(a + 1, rim - 2)}L${pt(a + 6, rim - 2)}L${pt(a + 9, 9)}Z`} fill={`url(#${rimId})`} />
      ))}
      <circle cx={cx} cy={cy} r={rim} fill="none" stroke={`url(#${rimId})`} strokeWidth="2.5" />
      <circle cx={cx} cy={cy} r={rim + 2.5} fill="none" stroke="#000" strokeOpacity="0.6" strokeWidth="1" />
      <circle cx={cx} cy={cy} r="9" fill="#1b1c1f" />
      <circle cx={cx} cy={cy} r="6" fill={`url(#${rimId})`} />
    </g>
  );
}

function FrontDetails({ p, rear, light, paint }: { p: FrontParams; rear: boolean; light: boolean; paint: string }) {
  const c = 300;
  const { beltY: by, shoulderHalf: sh, bottom: b, beltHalf: bh } = p;
  const dark = "#0b0c0e";
  if (rear) {
    const truck = p.cabWindow;
    const tlY = truck ? by + 8 : by + 24;
    return (
      <g>
        {truck ? (
          <>
            <rect x={c - sh + 14} y={by + 12} width={(sh - 14) * 2} height={b - by - 58} rx="4" fill="#000" opacity={light ? 0.08 : 0.18} />
            <rect x={c - 24} y={by + 30} width="48" height="8" rx="4" fill={dark} opacity="0.8" />
            <rect x={c - sh - 2} y={tlY} width="16" height="60" rx="3" fill="#9c1016" />
            <rect x={c + sh - 14} y={tlY} width="16" height="60" rx="3" fill="#9c1016" />
          </>
        ) : (
          <>
            <path d={`M${c - sh + 6} ${tlY}L${c - 70} ${tlY + 4}L${c - 74} ${tlY + 20}L${c - sh + 12} ${tlY + 20}Z`} fill="#9c1016" />
            <path d={`M${c + sh - 6} ${tlY}L${c + 70} ${tlY + 4}L${c + 74} ${tlY + 20}L${c + sh - 12} ${tlY + 20}Z`} fill="#9c1016" />
            <path d={`M${c - 70} ${tlY + 4}L${c + 70} ${tlY + 4}`} stroke="#000" strokeOpacity="0.4" strokeWidth="1.5" />
          </>
        )}
        <rect x={c - 46} y={b - 72} width="92" height="30" rx="3" fill="#d9dbde" opacity="0.85" />
        <rect x={c - 46} y={b - 72} width="92" height="30" rx="3" fill="none" stroke="#000" strokeOpacity="0.4" />
        <path d={`M${c - sh + 20} ${b - 32}L${c + sh - 20} ${b - 32}`} stroke="#000" strokeOpacity="0.45" strokeWidth="2" />
        <rect x={c - sh + 40} y={b - 22} width={(sh - 40) * 2} height="10" rx="3" fill={dark} opacity="0.85" />
      </g>
    );
  }
  return (
    <g>
      <path d={`M${c - bh + 30} ${by + 4}C${c - 90} ${by + 30} ${c - 100} ${by + 40} ${c - 112} ${by + 46}M${c + bh - 30} ${by + 4}C${c + 90} ${by + 30} ${c + 100} ${by + 40} ${c + 112} ${by + 46}`} fill="none" stroke="#000" strokeOpacity={light ? 0.18 : 0.4} strokeWidth="1.5" />
      <path d={`M${c - sh + 12} ${by + 44}L${c - 96} ${by + 50}L${c - 102} ${by + 66}L${c - sh + 18} ${by + 64}Z`} fill="#e9eef5" opacity="0.92" />
      <path d={`M${c + sh - 12} ${by + 44}L${c + 96} ${by + 50}L${c + 102} ${by + 66}L${c + sh - 18} ${by + 64}Z`} fill="#e9eef5" opacity="0.92" />
      <path d={`M${c - 84} ${by + 54}L${c + 84} ${by + 54}L${c + 74} ${by + 86}L${c - 74} ${by + 86}Z`} fill={dark} />
      {[0, 1, 2].map((i) => (
        <path key={i} d={`M${c - 78 + i * 3} ${by + 63 + i * 8}L${c + 78 - i * 3} ${by + 63 + i * 8}`} stroke="#2a2c30" strokeWidth="1.5" />
      ))}
      <path d={`M${c - 120} ${b - 40}L${c + 120} ${b - 40}L${c + 108} ${b - 18}L${c - 108} ${b - 18}Z`} fill={dark} opacity="0.92" />
      {[-1, 1].map((s) => {
        const d = `M${c + s * (bh + 10)} ${by - 4}L${c + s * (bh + 48)} ${by - 12}Q${c + s * (bh + 58)} ${by + 2} ${c + s * (bh + 44)} ${by + 10}L${c + s * (bh + 10)} ${by + 6}Z`;
        return (
          <g key={s}>
            <path d={d} fill={paint} />
            <path d={d} fill="#000" opacity={light ? 0.15 : 0.35} />
          </g>
        );
      })}
    </g>
  );
}
