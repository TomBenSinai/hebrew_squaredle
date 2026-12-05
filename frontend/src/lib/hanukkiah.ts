/**
 * The hanukkiah's drawing, shared by the header icon (features/Hanukkiah.tsx)
 * and the share picture (lib/shareImage.ts): nine branches, four arcs a side
 * around the shamash, which stands raised on the middle stem. In a 44x36 box.
 */
export const VIEW = { w: 44, h: 36 };
const MID = 22;
const STEP = 4.6;
const TOP = 15;                      // where the eight candles stand
const RAISE = 5;                     // the shamash stands this much higher
/** steps from the middle for the candles of days 1..8: they go in from the right */
const DAY_STEP = [4, 3, 2, 1, -1, -2, -3, -4];

export interface Candle { cx: number; top: number; flame: string }

function flame(cx: number, base: number) {
  const tip = base - 6.4;
  return `M${cx} ${tip}C${cx + 2.2} ${tip + 3} ${cx + 2.1} ${base - .5} ${cx} ${base}`
    + `C${cx - 2.1} ${base - .5} ${cx - 2.2} ${tip + 3} ${cx} ${tip}Z`;
}

const candle = (cx: number, top: number): Candle => ({ cx, top, flame: flame(cx, top - 5.4) });

/** The branches, stem, base and cups, as stroked paths: [d, stroke width]. */
export const FRAME: [string, number][] = [
  ...[1, 2, 3, 4].map((k): [string, number] =>
    [`M${MID - k * STEP} ${TOP}A${k * STEP} ${k * STEP * .62} 0 0 0 ${MID + k * STEP} ${TOP}`, 1.5]),
  [`M${MID} ${TOP - RAISE}V32`, 1.5],
  [`M${MID - 7} 33.2H${MID + 7}`, 2.4],
  ...DAY_STEP.map((k): [string, number] => [`M${MID + k * STEP - 1.8} ${TOP}H${MID + k * STEP + 1.8}`, 2.2]),
  [`M${MID - 1.8} ${TOP - RAISE}H${MID + 1.8}`, 2.2],
];

/**
 * The candles burning, shamash first. `lit` is how many (day N burns the N
 * rightmost), or which days' candles (1-8), e.g. the Hanukkah boards solved.
 */
export function candles(lit: number | number[]): Candle[] {
  const days = typeof lit === "number"
    ? Array.from({ length: Math.max(0, Math.min(8, Math.round(lit))) }, (_, i) => i + 1)
    : lit.filter(d => d >= 1 && d <= 8);
  return [candle(MID, TOP - RAISE), ...days.map(d => candle(MID + DAY_STEP[d - 1] * STEP, TOP))];
}

/** As an SVG file in fixed colours, for a canvas to draw. */
export function hanukkiahSvg(lit: number | number[], c: { metal: string; candle: string; flame: string }): string {
  const frame = FRAME.map(([d, w]) => `<path d="${d}" stroke-width="${w}"/>`).join("");
  const lights = candles(lit).map(k =>
    `<rect x="${k.cx - 1.1}" y="${k.top - 5}" width="2.2" height="5" rx=".5" fill="${c.candle}"/>`
    + `<path d="${k.flame}" fill="${c.flame}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW.w} ${VIEW.h}">`
    + `<g fill="none" stroke="${c.metal}" stroke-linecap="round">${frame}</g>${lights}</svg>`;
}
