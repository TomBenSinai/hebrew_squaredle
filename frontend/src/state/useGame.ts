import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import type { CellCounts, DayProgress, FoundWord, PublicBoard, Reveal } from "../api/types";
import { answerLookup, type Hit, type Lookup } from "../lib/answers";
import { norm, withFinal } from "../lib/hebrew";
import { useFlash } from "../hooks/useFlash";
import { findPath, makeLayout, pathCells, type Layout } from "../lib/layout";
import { loadBoard } from "../lib/mamad";
import { groupOfLength, hintById, letterFraction, openHints, type HintId } from "../lib/scoring";
import { addMiss } from "./misses";
import { playerId, progressStore } from "./progressStore";

export const MIN_LEN = 4;

export type ToastKind = "main" | "bonus" | "bad" | "info";
export interface Toast {
  kind: ToastKind;
  text: string;
  /** a found word inside `text`: tapping it opens its definition */
  word?: string;
  /** a second line: the find opened a new hint */
  note?: { hint: HintId; text: string };
  /** a word that's not in the list: the player can say it's missing (path: on the stored board) */
  report?: { word: string; path: number[] };
}

/** The messages a swipe can get, shared with the tutorial so it teaches the real thing. */
export const say = {
  /** null: a lone tile is no attempt at a word, so it gets no message */
  tooShort: (key: string): Toast | null => (key.length > 1 ? { kind: "info", text: `צריך לפחות ${MIN_LEN} אותיות` } : null),
  notInList: (key: string): Toast => ({ kind: "bad", text: `${withFinal(key)} לא ברשימה` }),
  /** `who`: on a shared board, the other player who found it */
  again: (w: string, who?: string | null): Toast =>
    ({ kind: "info", text: `${w} כבר נמצאה${who ? ` · ${who}` : ""}`, word: w }),
  found: (w: string): Toast => ({ kind: "main", text: w, word: w }),
};

export interface Game {
  board: PublicBoard;
  layout: Layout;
  found: FoundWord[];
  /** the word found last, underlined in the list */
  fresh: string | null;
  /** shown cells that some unfound main word still uses (null until known) */
  live: Set<number> | null;
  /** tile numbers the player has unlocked, per shown cell (null until known) */
  hints: Hints | null;
  /** the main words still missing, part-spelled; null until the hint is open */
  reveals: Reveal[] | null;
  toast: Toast | null;
  /** a swiped word waiting for the server's answer, shown in place of the toast */
  pending: string | null;
  /** a word's path lit up on the board for a moment */
  flash: { cells: number[]; bonus: boolean } | null;
  showWord: (word: string) => void;
  submit: (path: number[]) => void;
  rotate: () => void;
  /** take the day's free word (board.gift): the slot picked, or any; rejects when it can't */
  claimGift: (slot?: Reveal) => Promise<void>;
}

export interface Hints {
  /** unfound main words that start at each shown cell */
  starts?: number[];
  /** unfound main words that pass through each shown cell */
  uses?: number[];
}

/** Where a board's progress is kept: on this device and the account, or with a room. */
interface Store {
  load: () => DayProgress;
  save: (p: DayProgress) => void;
}

/** Whoever found a word on a shared board; null when it was this player, or nobody known. */
export interface Finder { name: string; hue: number }

/** A board played with others (useRoom.ts): theirs and ours together. */
export interface SharedGame {
  /** the room and its round: changes with each new board */
  key: string;
  board: string;
  /** everything found so far; changes by itself as the others find words */
  progress: DayProgress;
  store: Store;
  finder: (by: number | undefined) => Finder | null;
}

/**
 * The words found that are on this board as it is now. A board remade after
 * players found words on it (a day regenerated on purpose) would otherwise keep
 * showing, and counting, words it no longer has: those go, and the rest take the
 * board's category. Without hashed answers (an older API) the words stay as they are.
 */
function onBoard(p: DayProgress, lookup: Lookup | null): DayProgress {
  if (!lookup) return p;
  const found: FoundWord[] = p.found.flatMap(f => {
    const h = lookup(norm(f.w));
    return h ? [{ w: h.word, cat: h.cat, ...(h.theme ? { theme: true } : {}), ...(f.gift ? { gift: true } : {}),
      ...(f.by !== undefined ? { by: f.by } : {}) }] : [];
  });
  const same = found.length === p.found.length && found.every((f, i) =>
    f.w === p.found[i].w && f.cat === p.found[i].cat && !!f.theme === !!p.found[i].theme
    && !!f.gift === !!p.found[i].gift && f.by === p.found[i].by);
  return same ? p : { ...p, found };
}

/** One day's board and this player's progress on it; or a room's (`date` is then its board's id). */
export function useGame(date: string | null, shared: SharedGame | null = null): { game: Game | null; error: string | null } {
  const [board, setBoard] = useState<PublicBoard | null>(null);
  const [progress, setProgress] = useState<DayProgress>({ found: [], rot: 0 });
  // with the main finds they were counted for (mainKey below)
  const [counts, setCounts] = useState<(CellCounts & { key: string }) | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  // only the latest swipe may set the message (answers can arrive out of order)
  const submitSeq = useRef(0);
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flashWord, showWord, clearFlash] = useFlash<string>();
  const dateRef = useRef(date);
  dateRef.current = date;
  // the latest progress, readable at once (swipes can come faster than renders)
  const progressRef = useRef(progress);

  const sharedRef = useRef(shared);
  sharedRef.current = shared;
  const sharedKey = shared?.key ?? null;
  // where the board on screen saves to, and the room's round it is (null: not a room's)
  const storeRef = useRef<Store | null>(null);
  const shown = useRef(false);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!date) return;
    let stale = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let told = false;
    setError(null);
    const load = () => loadBoard(date).then(b => {
      if (stale) return;
      setBoard(b);
      shown.current = true;
      const store = sharedRef.current?.store
        ?? { load: () => progressStore.load(date), save: (p: DayProgress) => progressStore.save(date, p) };
      storeRef.current = store;
      setLoadedKey(sharedKey);
      const stored = store.load();
      progressRef.current = onBoard(stored, answerLookup(b.salt, b.answers));
      if (progressRef.current !== stored) store.save(progressRef.current);
      setProgress(progressRef.current);
      setToast(null);
      setPending(null);
      submitSeq.current++;
      setFresh(null);
      clearFlash();
      setCounts(null);
    }).catch(e => {
      if (stale) return;
      // no reception, and there's a board on screen: it stays up until the new one comes
      if (sharedKey || (shown.current && !(e instanceof ApiError))) {
        retry = setTimeout(load, 3000);
        if (!sharedKey && !told) setToast({ kind: "info", text: "אין קליטה. הלוח ייפתח כשתחזור" });
        told = true;
      } else setError("לא הצלחנו לטעון את הלוח");
    });
    load();
    return () => { stale = true; clearTimeout(retry); };
  }, [date, sharedKey, clearFlash]);

  const layout = useMemo(
    () => (board ? makeLayout(board.mask, board.letters, progress.rot) : null),
    [board, progress.rot],
  );

  // grey out letters no remaining main word needs, and count what's left on
  // each; only main finds change this
  const mainKey = progress.found.filter(f => f.cat === "main").map(f => f.w).join(" ");
  useEffect(() => {
    if (!board) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // the numbers stay hidden until counts for these finds arrive, so keep
    // trying: back off up to 30s, and go again as soon as we're back online
    let delay = 2000;
    const load = () => {
      clearTimeout(timer);
      api.liveCells(board.date, mainKey ? mainKey.split(" ") : [])
        .then(r => { if (!stale) setCounts({ ...r, key: mainKey }); })
        .catch(() => {
          if (stale) return;
          timer = setTimeout(load, delay);
          delay = Math.min(delay * 2, 30000);
        });
    };
    load();
    window.addEventListener("online", load);
    return () => {
      stale = true;
      clearTimeout(timer);
      window.removeEventListener("online", load);
    };
  }, [board, mainKey]);

  const live = useMemo(() => {
    if (!layout || !counts) return null;
    const set = new Set(counts.cells);
    return new Set(layout.base.flatMap((b, i) => (set.has(b) ? [i] : [])));
  }, [layout, counts]);

  // numbers counted before the latest finds still include them: until the new
  // counts arrive, hide the ones those words can change (the cells on any of
  // their paths) and keep the rest, so the untouched numbers don't blink
  const hints = useMemo((): Hints | null => {
    if (!layout || !counts) return null;
    const { starts, uses } = counts;
    const stale = { cells: new Set<number>(), starts: new Set<number>() };
    if (counts.key !== mainKey) {
      const had = new Set(counts.key ? counts.key.split(" ") : []);
      for (const w of mainKey.split(" ")) {
        if (had.has(w)) continue;
        const p = pathCells(layout, w);
        p.cells.forEach(c => stale.cells.add(c));
        p.starts.forEach(c => stale.starts.add(c));
      }
    }
    return {
      starts: starts && layout.base.map((b, i) => (stale.starts.has(i) ? 0 : starts[b])),
      uses: uses && layout.base.map((b, i) => (stale.cells.has(i) ? 0 : uses[b])),
    };
  }, [layout, counts, mainKey]);
  // the slots must not blank out on every find while the new counts load: keep
  // the ones we have and drop those the words found since then have filled.
  // Slots that spell the same still differ in `at` (their place in the a-b
  // sort), so of those take the one whose place is the word's own: the found
  // words before it plus the slots still before it
  const reveals = useMemo((): Reveal[] | null => {
    if (!counts?.reveals) return null;
    if (counts.key === mainKey) return counts.reveals;
    const had = new Set(counts.key ? counts.key.split(" ") : []);
    const known = [...had].map(norm);
    const left = [...counts.reveals];
    for (const w of mainKey ? mainKey.split(" ") : []) {
      if (had.has(w)) continue;
      const key = norm(w);
      const fits = (r: Reveal) => r.n === key.length && key.startsWith(r.pre) && key.endsWith(norm(r.post));
      const rank = (r: Reveal) =>
        known.filter(k => groupOfLength(k.length) === groupOfLength(key.length) && k < key).length
        + left.filter(o => o !== r && groupOfLength(o.n) === groupOfLength(r.n) && o.at !== undefined && o.at < r.at!).length;
      const i = left.findIndex(r => fits(r) && r.at === rank(r));
      const j = i >= 0 ? i : left.findIndex(fits);
      if (j >= 0) left.splice(j, 1);
      known.push(key);
    }
    return left;
  }, [counts, mainKey]);

  const update = useCallback((fn: (p: DayProgress) => DayProgress) => {
    const next = fn(progressRef.current);
    progressRef.current = next;
    setProgress(next);
    storeRef.current?.save(next);
    return next;
  }, []);

  // swipes are checked here against the hashed words; an API from before
  // them leaves it to the server
  const lookup = useMemo(() => (board ? answerLookup(board.salt, board.answers) : null), [board]);

  // the others' words land as they come; how the board is turned is each player's own
  const arrived = shared?.progress;
  useEffect(() => {
    if (!arrived || !board || loadedKey === null || loadedKey !== sharedKey) return;
    const now = onBoard(arrived, lookup);
    progressRef.current = { found: now.found, rot: progressRef.current.rot };
    setProgress(progressRef.current);
  }, [arrived, board, lookup, loadedKey, sharedKey]);

  const flash = useMemo(() => {
    if (!layout || !flashWord) return null;
    const bonus = progress.found.some(f => f.w === flashWord && f.cat === "bonus");
    return { cells: findPath(layout, flashWord) ?? [], bonus };
  }, [layout, flashWord, progress.found]);

  const submit = useCallback((path: number[]) => {
    if (!board || !layout) return;
    const key = path.map(i => layout.letters[i]).join("");
    const seq = ++submitSeq.current;
    setPending(null);
    if (key.length < MIN_LEN) {
      setToast(say.tooShort(key));
      return;
    }
    const prev = progressRef.current.found.find(f => norm(f.w) === key);
    if (prev) {
      const again = say.again(prev.w, sharedRef.current?.finder(prev.by)?.name);
      setToast(prev.cat === "bonus" ? { ...again, kind: "bonus", text: `בונוס · ${again.text}` } : again);
      return;
    }
    const date = board.date;
    // answers can arrive out of order: the newest swipe owns the readout
    const latest = () => submitSeq.current === seq;
    const answer = (t: Toast) => {
      if (!latest()) return;
      setPending(null);
      setToast(t);
    };
    const settle = (r: Hit | null) => {
      if (dateRef.current !== date) return;
      if (!r) {
        const base = path.map(i => layout.base[i]);
        addMiss(date, key, base);
        answer({ ...say.notInList(key), report: { word: withFinal(key), path: base } });
        return;
      }
      const { word: w, theme } = r;
      if (progressRef.current.found.some(f => f.w === w)) {
        answer(say.again(w));
        return;
      }
      const before = progressRef.current.found;
      const found: FoundWord[] = [...before, { w, cat: r.cat, ...(theme ? { theme } : {}) }];
      update(p => ({ ...p, found }));
      // this find opened a new hint: say so under its own message
      const openFor = (f: FoundWord[]) => openHints(letterFraction(f, board.mainLetters));
      const was = openFor(before);
      const opened = [...openFor(found)].find(id => !was.has(id));
      const hint = opened && hintById(opened);
      const note = hint ? { hint: hint.id, text: hint.note } : undefined;
      const done = r.cat === "main" && found.filter(f => f.cat === "main").length === board.mainTotal;
      // the word is scored either way, but a newer swipe keeps the underline
      if (latest()) setFresh(w);
      if (done) answer({ kind: "main", text: `${w}! סיימתם את כל המילים`, word: w });
      else if (r.cat === "bonus") answer({ kind: "bonus", text: `בונוס! ${w}`, word: w });
      else if (theme) answer({ kind: "main", text: `★ ${w} · מילת נושא`, word: w, note });
      else answer({ ...say.found(w), note });
    };
    // checked here, the answer lands with the swipe's end, in the same render
    if (lookup) {
      settle(lookup(key));
      return;
    }
    // keep the swiped word up until the server answers, instead of the old message
    setToast(null);
    setPending(withFinal(key));
    api.check(date, path.map(i => layout.base[i]))
      .then(r => settle(r.status === "main" || r.status === "bonus"
        ? { word: r.word, cat: r.status, theme: r.theme } : null))
      .catch(() => answer({ kind: "bad", text: "אין חיבור לשרת, נסו שוב" }));
  }, [board, layout, lookup, update]);

  const claimGift = useCallback(async (slot?: Reveal) => {
    if (!board) return;
    const date = board.date;
    const main = progressRef.current.found.filter(f => f.cat === "main").map(f => f.w);
    const pick = slot?.at !== undefined ? { n: slot.n, at: slot.at } : undefined;
    const r = await api.gift(playerId(), date, main, pick);
    if (dateRef.current !== date) return;
    const w = r.word;
    // asked again (given on another device), it may be found here already: just mark it
    update(p => ({
      ...p,
      found: p.found.some(f => f.w === w)
        ? p.found.map(f => (f.w === w ? { ...f, gift: true } : f))
        : [...p.found, { w, cat: r.status, ...(r.theme ? { theme: true } : {}), gift: true }],
    }));
    submitSeq.current++;
    setPending(null);
    setFresh(w);
    setToast({ kind: "main", text: `${w} · דמי חנוכה`, word: w });
    showWord(w);
  }, [board, update, showWord]);

  const rotate = useCallback(() => {
    if (board) update(p => ({ ...p, rot: (p.rot + 1) % 4 }));
  }, [board, update]);

  if (!board || !layout || board.date !== date) return { game: null, error };
  return {
    game: { board, layout, found: progress.found, fresh, live, hints, reveals, toast, pending, flash, showWord, submit, rotate, claimGift },
    error,
  };
}
