import type { DayProgress, DaySummary } from "../api/types";

/** Hanukkah: the skin's name, and its days' candles by name. */
export const HANUKKAH = "hanukkah";
export const NIGHTS = 8;
const ORDINALS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שביעי", "שמיני"];

/** "נר שלישי של חנוכה" for day 3 */
export const candleName = (day: number) => `נר ${ORDINALS[day - 1] ?? day} של חנוכה`;

/**
 * Which of this Hanukkah's boards (by its day, 1-8) the player solved, every
 * main word, from what this device holds. "This Hanukkah": the year of `date`.
 * The server counts the same for the שמונה נרות badge (backend/app/achievements.py).
 */
export function hanukkahSolved(days: DaySummary[], all: Record<string, DayProgress>, date: string): number[] {
  return days
    .filter(d => d.skin?.name === HANUKKAH && d.skin.day && d.date.slice(0, 4) === date.slice(0, 4))
    .filter(d => new Set((all[d.date]?.found ?? []).filter(f => f.cat === "main").map(f => f.w)).size >= d.mainTotal)
    .map(d => d.skin!.day!)
    .sort((a, b) => a - b);
}
