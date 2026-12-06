import { api } from "../api/client";

/**
 * Wrong guesses, sent now and then so the admin panel can count which words
 * players expect and the board lacks. No player id goes with them. Each counts
 * once per board and page load; what doesn't get through is dropped.
 */
const WAIT = 60_000;
const BATCH = 40;                                   // MissesIn in backend/app/main.py

const seen = new Set<string>();
const waiting = new Map<string, number[][]>();      // board id -> paths on the stored board
let timer: ReturnType<typeof setTimeout> | undefined;

function flush() {
  clearTimeout(timer);
  timer = undefined;
  for (const [date, paths] of waiting) api.misses(date, paths).catch(() => {});
  waiting.clear();
}

export function addMiss(date: string, word: string, path: number[]) {
  const id = `${date} ${word}`;
  if (seen.has(id)) return;
  seen.add(id);
  const paths = waiting.get(date) ?? [];
  paths.push(path);
  waiting.set(date, paths);
  if (paths.length >= BATCH) flush();
  else timer ??= setTimeout(flush, WAIT);
}

document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
