import type { CoverageKey } from "@/lib/catalog/coverage";

/**
 * Hand-authored vehicle line art for the shade visualizer. Side views use a
 * 1000×400 canvas (front of the car on the left); front/rear views use 600×400.
 * Every glass area is its own path mapped to a coverage key so the visualizer,
 * pricing engine and job sheets speak the same vocabulary.
 */

export type BodyKey = "sedan" | "suv" | "truck" | "coupe" | "hatchback";
export type ViewKey = "side" | "front" | "rear";

export type GlassPart = { id: string; label: string; coverage: CoverageKey; d: string };

export type SideArt = {
  tx: number;
  body: string;
  glass: GlassPart[];
  trim: string[];
  lines: string[];
  interior: string[];
  wheels: [number, number][];
  tire: number;
  sill: string;
  headlight: string;
  taillight: string;
  mirror: string;
  handles: [number, number][];
  extras?: string[];
};

export type BodyDef = { key: BodyKey; label: string; classKey: string; side: SideArt; front: FrontParams; rear: FrontParams };

export type FrontParams = {
  roofY: number;
  roofHalf: number;
  beltY: number;
  beltHalf: number;
  shoulderHalf: number;
  bottom: number;
  /** Pickup trucks: rear view shows a small cab window above the tailgate. */
  cabWindow?: boolean;
};

const sedan: SideArt = {
  tx: 0,
  body: "M58 282C56 258 66 240 100 233C160 226 250 216 322 207C362 186 412 150 462 130C525 112 612 110 668 124C714 138 748 164 782 186C836 190 884 192 920 196C940 199 950 214 950 236L952 284C952 298 944 306 928 306L834 306A64 64 0 1 0 706 306L294 306A64 64 0 1 0 166 306L88 306C70 306 60 298 58 282Z",
  glass: [
    { id: "windshield", label: "Windshield", coverage: "windshield", d: "M330 206C368 186 414 152 462 132L471 139C426 158 382 190 352 207Z" },
    { id: "front_door", label: "Front door glass", coverage: "front_two", d: "M380 204C408 184 444 158 478 145C504 137 532 135 556 135L558 202Z" },
    { id: "rear_door", label: "Rear door glass", coverage: "rear_sides", d: "M576 135C610 134 638 136 660 141L686 160L686 199L576 202Z" },
    { id: "quarter", label: "Rear quarter glass", coverage: "rear_sides", d: "M693 166L728 193L693 197Z" },
    { id: "rear_windshield", label: "Rear windshield", coverage: "rear_windshield", d: "M674 129C716 143 748 166 777 185L758 188C730 170 702 151 670 139Z" },
    { id: "sunroof", label: "Sunroof", coverage: "sunroof", d: "M520 116C560 111 600 111 632 115L630 122C600 118 560 118 522 123Z" },
  ],
  trim: ["M558 133L576 133L576 203L558 203Z", "M686 158L693 163L693 198L686 199Z"],
  lines: [
    "M368 207C362 242 362 274 372 306",
    "M567 204L567 306",
    "M736 197C742 214 738 232 720 246",
    "M790 190C798 198 806 200 822 199",
  ],
  interior: ["M500 168C500 158 506 152 516 152L530 152C540 152 544 158 544 168L544 190L500 190Z", "M610 166C610 156 616 150 626 150L640 150C650 150 654 156 654 166L654 190L610 190Z", "M410 196C420 184 436 178 448 182"],
  wheels: [
    [230, 300],
    [770, 300],
  ],
  tire: 54,
  sill: "M294 306L706 306L700 291L300 291Z",
  headlight: "M66 250C82 240 114 236 152 238L143 252C112 254 84 256 66 259Z",
  taillight: "M930 205C942 209 948 219 949 231L912 227C914 217 920 209 930 205Z",
  mirror: "M384 201C372 195 352 197 347 205C344 213 358 218 378 214Z",
  handles: [
    [496, 222],
    [656, 219],
  ],
};

const suv: SideArt = {
  tx: 18,
  body: "M54 276C52 246 60 214 92 208C160 202 240 198 318 196C352 172 392 124 432 104C520 92 700 90 846 96C872 98 884 108 890 124C900 160 906 200 908 236L912 280C912 294 904 302 888 302L833 302A68 68 0 1 0 697 302L303 302A68 68 0 1 0 167 302L84 302C66 302 56 292 54 276Z",
  glass: [
    { id: "windshield", label: "Windshield", coverage: "windshield", d: "M324 194C358 170 396 126 434 106L444 112C406 134 370 176 344 196Z" },
    { id: "front_door", label: "Front door glass", coverage: "front_two", d: "M372 194C398 168 428 130 456 116C480 110 520 108 556 108L558 194Z" },
    { id: "rear_door", label: "Rear door glass", coverage: "rear_sides", d: "M576 108C620 107 660 106 700 106L702 192L576 194Z" },
    { id: "quarter", label: "Rear quarter glass", coverage: "rear_sides", d: "M716 106C770 105 820 104 852 106C862 108 868 116 870 128L876 186L716 190Z" },
    { id: "rear_windshield", label: "Rear windshield", coverage: "rear_windshield", d: "M874 103C884 110 888 122 890 136L898 186L889 187L882 132C880 120 876 112 866 106Z" },
    { id: "sunroof", label: "Sunroof", coverage: "sunroof", d: "M470 96C540 92 610 91 662 92L662 99C610 98 540 99 472 103Z" },
  ],
  trim: ["M558 106L576 106L576 195L558 195Z", "M702 105L716 105L716 191L702 192Z"],
  lines: ["M362 198C356 236 358 270 366 302", "M567 196L567 302", "M716 192C724 220 720 240 700 254", "M60 262L120 262"],
  interior: ["M486 140C486 130 492 124 502 124L520 124C530 124 534 130 534 140L534 180L486 180Z", "M610 138C610 128 616 122 626 122L644 122C654 122 658 128 658 138L658 180L610 180Z", "M760 138C760 128 766 122 776 122L792 122C802 122 806 128 806 138L806 180L760 180Z"],
  wheels: [
    [235, 296],
    [765, 296],
  ],
  tire: 58,
  sill: "M303 302L697 302L692 284L308 284Z",
  headlight: "M60 226C78 216 114 212 150 214L144 228C110 230 82 232 60 234Z",
  taillight: "M895 150C903 152 907 160 908 172L910 212L898 210C897 190 896 170 895 150Z",
  mirror: "M376 192C364 184 342 186 338 196C335 205 350 210 370 206Z",
  handles: [
    [494, 214],
    [650, 212],
  ],
  extras: ["M470 88L830 86", "M837 302A72 72 0 0 0 693 302", "M171 302A72 72 0 0 1 299 302"],
};

const truck: SideArt = {
  tx: -4,
  body: "M44 280C42 246 50 214 84 206L300 196C330 176 370 130 404 108C460 98 560 96 640 98C656 99 664 108 666 120L672 200L952 200C958 200 962 206 962 214L964 284C964 296 958 302 944 302L860 302A70 70 0 1 0 720 302L285 302A70 70 0 1 0 145 302L74 302C56 302 46 294 44 280Z",
  glass: [
    { id: "windshield", label: "Windshield", coverage: "windshield", d: "M306 194C336 172 372 132 406 110L416 116C384 138 350 178 326 196Z" },
    { id: "front_door", label: "Front door glass", coverage: "front_two", d: "M352 194C378 166 408 130 434 118C456 112 490 111 520 111L522 194Z" },
    { id: "rear_door", label: "Rear door glass", coverage: "rear_sides", d: "M538 111L626 112C634 113 638 120 639 130L641 192L538 194Z" },
    { id: "rear_windshield", label: "Rear window (cab)", coverage: "rear_windshield", d: "M651 111L657 112C661 117 662 124 662 132L665 190L654 190Z" },
    { id: "sunroof", label: "Sunroof", coverage: "sunroof", d: "M450 100C500 97 550 96 592 97L592 104C550 103 500 104 452 107Z" },
  ],
  trim: ["M522 110L538 110L538 195L522 195Z", "M641 112L651 111L654 191L642 192Z"],
  lines: ["M342 198C338 236 340 268 346 302", "M530 196L530 302", "M660 196L662 302", "M676 204L676 302", "M690 232L948 228", "M950 206L952 298", "M672 200L952 200"],
  interior: ["M452 146C452 136 458 130 468 130L486 130C496 130 500 136 500 146L500 184L452 184Z", "M568 146C568 136 574 130 584 130L600 130C610 130 614 136 614 146L614 184L568 184Z"],
  wheels: [
    [215, 296],
    [790, 296],
  ],
  tire: 60,
  sill: "M285 302L660 302L656 286L289 286Z",
  headlight: "M50 222C66 214 100 212 132 214L128 230C98 232 70 234 50 236Z",
  taillight: "M953 210L962 212L962 252L953 252Z",
  mirror: "M364 192C352 182 328 182 322 194C318 206 336 212 360 206Z",
  handles: [
    [456, 214],
    [590, 214],
  ],
  extras: ["M44 240L62 240L62 272L44 272Z", "M864 302A74 74 0 0 0 716 302", "M149 302A74 74 0 0 1 281 302"],
};

const coupe: SideArt = {
  tx: 0,
  body: "M60 286C58 264 70 248 104 242C180 234 280 224 356 214C400 192 450 158 500 140C556 126 612 124 650 132C710 146 770 176 830 196C870 198 900 200 924 204C942 208 950 222 950 242L952 288C952 300 944 308 928 308L829 308A64 64 0 1 0 701 308L304 308A64 64 0 1 0 176 308L90 308C72 308 62 300 60 286Z",
  glass: [
    { id: "windshield", label: "Windshield", coverage: "windshield", d: "M364 212C404 192 452 160 502 142L510 148C462 166 416 196 386 213Z" },
    { id: "front_door", label: "Door glass", coverage: "front_two", d: "M414 211C444 190 480 164 514 152C550 141 592 139 624 143L642 205L414 211Z" },
    { id: "quarter", label: "Rear quarter glass", coverage: "rear_sides", d: "M654 147L736 192L656 204Z" },
    { id: "rear_windshield", label: "Rear windshield", coverage: "rear_windshield", d: "M656 135C714 149 772 177 826 196L804 198C758 180 706 160 652 146Z" },
    { id: "sunroof", label: "Sunroof", coverage: "sunroof", d: "M540 129C570 125 600 125 626 128L626 135C600 132 570 132 542 136Z" },
  ],
  trim: ["M623 142L654 146L656 205L641 206Z"],
  lines: ["M398 214C394 246 394 278 402 308", "M672 206C678 230 676 250 664 266", "M790 194C800 204 812 206 830 205"],
  interior: ["M520 176C520 166 526 160 536 160L550 160C560 160 564 166 564 176L564 198L520 198Z", "M612 180C612 172 618 166 626 166L638 166C646 166 650 172 650 180L650 200L612 200Z"],
  wheels: [
    [240, 304],
    [765, 304],
  ],
  tire: 54,
  sill: "M304 308L701 308L696 294L308 294Z",
  headlight: "M68 258C86 248 124 244 164 246L154 260C120 262 90 264 68 266Z",
  taillight: "M928 211C942 215 948 225 949 237L906 233C910 223 918 213 928 211Z",
  mirror: "M418 208C406 202 386 204 381 212C378 220 392 225 412 221Z",
  handles: [[588, 228]],
};

const hatchback: SideArt = {
  tx: 64,
  body: "M66 282C64 258 76 240 110 234C170 226 250 216 318 206C356 182 404 142 452 122C520 108 620 106 720 112C752 114 770 124 780 140C792 170 800 204 804 236L806 286C806 298 800 306 788 306L784 306A64 64 0 1 0 656 306L304 306A64 64 0 1 0 176 306L96 306C78 306 68 298 66 282Z",
  glass: [
    { id: "windshield", label: "Windshield", coverage: "windshield", d: "M326 204C362 182 408 144 454 124L462 130C418 150 374 184 346 205Z" },
    { id: "front_door", label: "Front door glass", coverage: "front_two", d: "M376 203C402 182 436 152 466 138C492 128 524 124 552 123L554 201Z" },
    { id: "rear_door", label: "Rear door glass", coverage: "rear_sides", d: "M570 123C610 122 646 122 680 122L682 197L570 200Z" },
    { id: "quarter", label: "Rear quarter glass", coverage: "rear_sides", d: "M690 123C714 121 732 122 742 127L752 190L690 194Z" },
    { id: "rear_windshield", label: "Rear windshield", coverage: "rear_windshield", d: "M760 118C772 126 780 140 786 156L796 200L786 200L776 158C772 144 765 133 754 124Z" },
    { id: "sunroof", label: "Sunroof", coverage: "sunroof", d: "M480 113C540 109 600 108 650 110L650 117C600 115 540 116 482 120Z" },
  ],
  trim: ["M554 121L570 121L570 201L554 201Z", "M682 121L690 121L690 195L682 196Z", "M742 126L754 124L764 190L752 191Z"],
  lines: ["M366 207C360 242 360 274 370 306", "M562 202L562 306", "M690 196C696 222 690 240 670 254", "M72 268L126 268"],
  interior: ["M486 158C486 148 492 142 502 142L518 142C528 142 532 148 532 158L532 188L486 188Z", "M604 156C604 146 610 140 620 140L636 140C646 140 650 146 650 156L650 188L604 188Z"],
  wheels: [
    [240, 300],
    [720, 300],
  ],
  tire: 54,
  sill: "M304 306L656 306L651 291L309 291Z",
  headlight: "M72 250C88 240 120 236 156 238L148 252C118 254 90 256 72 259Z",
  taillight: "M790 150C797 156 800 166 801 178L803 206L792 204C792 186 791 168 790 150Z",
  mirror: "M380 200C368 194 348 196 343 204C340 212 354 217 374 213Z",
  handles: [
    [490, 220],
    [640, 218],
  ],
};

/**
 * Lowers everything above the beltline by factor k (identity at the belt, so
 * paths stay continuous). Gives the long, low greenhouse of modern vehicles.
 */
function squashPath(d: string, belt: number, k: number) {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? [];
  const out: string[] = [];
  const y = (v: number) => (v >= belt ? v : Math.round((belt - (belt - v) * k) * 10) / 10);
  let cmd = "";
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (/[A-Za-z]/.test(t)) {
      cmd = t;
      out.push(t);
      i++;
      continue;
    }
    if (cmd === "A") {
      const [rx, ry, rot, large, sweep, x, yy] = tokens.slice(i, i + 7).map(Number);
      out.push(`${rx} ${ry} ${rot} ${large} ${sweep} ${x} ${y(yy)}`);
      i += 7;
    } else {
      out.push(`${tokens[i]} ${y(Number(tokens[i + 1]))}`);
      i += 2;
    }
  }
  return out.join(" ").replace(/ ([A-Za-z]) /g, "$1").replace(/^([A-Za-z]) /, "$1");
}

function squash(art: SideArt, belt: number, k: number): SideArt {
  const s = (d: string) => squashPath(d, belt, k);
  return {
    ...art,
    body: s(art.body),
    glass: art.glass.map((g) => ({ ...g, d: s(g.d) })),
    trim: art.trim.map(s),
    lines: art.lines.map(s),
    interior: art.interior.map(s),
    extras: art.extras?.map(s),
    mirror: s(art.mirror),
  };
}

export const BODIES: Record<BodyKey, BodyDef> = {
  sedan: { key: "sedan", label: "Sedan", classKey: "sedan", side: squash(sedan, 206, 0.8), front: { roofY: 139, roofHalf: 118, beltY: 206, beltHalf: 206, shoulderHalf: 238, bottom: 312 }, rear: { roofY: 139, roofHalf: 118, beltY: 200, beltHalf: 200, shoulderHalf: 238, bottom: 312 } },
  suv: { key: "suv", label: "SUV", classKey: "suv", side: squash(suv, 196, 0.88), front: { roofY: 104, roofHalf: 140, beltY: 194, beltHalf: 216, shoulderHalf: 250, bottom: 316 }, rear: { roofY: 104, roofHalf: 146, beltY: 196, beltHalf: 206, shoulderHalf: 248, bottom: 316 } },
  truck: { key: "truck", label: "Pickup", classKey: "truck", side: squash(truck, 196, 0.9), front: { roofY: 104, roofHalf: 150, beltY: 192, beltHalf: 222, shoulderHalf: 256, bottom: 318 }, rear: { roofY: 104, roofHalf: 150, beltY: 196, beltHalf: 214, shoulderHalf: 256, bottom: 318, cabWindow: true } },
  coupe: { key: "coupe", label: "Coupe", classKey: "coupe", side: squash(coupe, 212, 0.84), front: { roofY: 152, roofHalf: 104, beltY: 214, beltHalf: 198, shoulderHalf: 244, bottom: 312 }, rear: { roofY: 152, roofHalf: 104, beltY: 208, beltHalf: 192, shoulderHalf: 244, bottom: 312 } },
  hatchback: { key: "hatchback", label: "Hatchback", classKey: "hatchback", side: squash(hatchback, 204, 0.84), front: { roofY: 127, roofHalf: 120, beltY: 204, beltHalf: 200, shoulderHalf: 232, bottom: 312 }, rear: { roofY: 127, roofHalf: 124, beltY: 200, beltHalf: 196, shoulderHalf: 232, bottom: 312 } },
};

export const BODY_ORDER: BodyKey[] = ["sedan", "suv", "truck", "coupe", "hatchback"];

/** Opacity of the tint layer for a VLT. Glass already blocks some light, so 70% film reads very light and 5% near-black. */
export function tintOpacity(vlt: number) {
  return Math.min(0.94, 0.95 * Math.pow(1 - Math.max(0, Math.min(100, vlt)) / 100, 1.4));
}

/** Film hue: ceramic/IR read slightly cool, carbon neutral, dyed slightly warm. */
export function tintColor(technology: string | null | undefined) {
  switch (technology) {
    case "ir_ceramic":
      return "#070b14";
    case "ceramic":
      return "#090c12";
    case "dyed":
      return "#110e0b";
    default:
      return "#0b0c0d";
  }
}

/** Coverage keys available for a body in the given view. */
export function coverageForBody(body: BodyKey): CoverageKey[] {
  return Array.from(new Set(BODIES[body].side.glass.map((g) => g.coverage)));
}
