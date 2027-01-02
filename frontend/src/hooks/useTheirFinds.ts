import { useEffect, useRef, useState } from "react";
import type { SharedGame } from "../state/useGame";

/** A word someone else in the room just found, to play on the board. */
export interface TheirFind {
  /** counts up, so the same word on another board is another find */
  n: number;
  w: string;
  name: string;
  hue: number;
}

/** One letter after another lights up, then the word stays a moment (Board.css has the same). */
export const LETTER_MS = 90;
export const STAY_MS = 1900;
const playTime = (w: string) => (w.length - 1) * LETTER_MS + STAY_MS;

// back from a screen that was off, a whole list can come at once: only the last ones play
const WAITING = 2;

/** The others' finds as they come in, one at a time. What was there on entering isn't news. */
export function useTheirFinds(shared: SharedGame | null): TheirFind | null {
  const [queue, setQueue] = useState<TheirFind[]>([]);
  const seen = useRef<{ key: string | null; words: Set<string> }>({ key: null, words: new Set() });
  const count = useRef(0);

  useEffect(() => {
    const key = shared?.key ?? null, found = shared?.progress.found ?? [];
    if (seen.current.key !== key) {
      seen.current = { key, words: new Set(found.map(f => f.w)) };
      setQueue([]);
      return;
    }
    const fresh = found.filter(f => !seen.current.words.has(f.w));
    fresh.forEach(f => seen.current.words.add(f.w));
    const theirs = fresh.flatMap(f => {
      const who = shared!.finder(f.by);
      return who ? [{ n: ++count.current, w: f.w, name: who.name, hue: who.hue }] : [];
    });
    if (theirs.length) setQueue(([now, ...rest]) => {
      const next = [...rest, ...theirs].slice(-WAITING);
      return now ? [now, ...next] : next;
    });
  }, [shared]);

  const now = queue[0] ?? null;
  useEffect(() => {
    if (!now) return;
    const t = setTimeout(() => setQueue(q => q.slice(1)), playTime(now.w));
    return () => clearTimeout(t);
  }, [now]);
  return now;
}
