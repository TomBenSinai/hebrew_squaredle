import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import type { DayProgress, FoundWord, Room, RoomPoll } from "../api/types";
import { endSession, playerId, sessionEnded } from "./progressStore";
import { invited, roomHue } from "../lib/together";
import type { SharedGame } from "./useGame";

/**
 * The room this device is in, if it is in one. The server is asked every few
 * seconds what's new. A word found here shows at once and waits in `waiting`
 * until the server has it, so a shelter with no reception only delays the
 * others' words, never loses one of ours.
 */

const EVERY = 2500;
const TOGETHER = 1500;                          // someone else is here now: their finds should show as they happen
const SLOWEST = 15_000;
const ROOM_KEY = "ribuon:room";                 // {code, name, away}: the room to come back to on a reload
const NAME_KEY = "ribuon:room-name";            // the last name used, to offer again
const WAITING_KEY = "ribuon:room-waiting";      // {code, round, found}

interface Seat { code: string; name: string; away?: boolean }
interface Waiting { code: string; round: number; found: FoundWord[] }

const read = <T,>(key: string): T | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
};
const write = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* private mode etc. */ }
};

export const lastRoomName = () => read<string>(NAME_KEY) ?? "";
export const keepRoomName = (name: string) => write(NAME_KEY, name);

/** The words found in a room that the server doesn't have yet, sent now: whether none is left. */
export async function sendRoomFinds(): Promise<boolean> {
  const w = read<Waiting>(WAITING_KEY);
  if (!w?.found.length) return true;
  try {
    await api.rooms.found(playerId(), w.code, w.round, w.found.map(f => f.w));
    return true;
  } catch (e) {
    // out of the room, or it's gone: nobody is waiting for them
    return e instanceof ApiError && (e.status === 403 || e.status === 404);
  }
}

export interface RoomControl {
  room: Room | null;
  /** has a place in a room, on its board or away from it */
  seated: boolean;
  /** back after a reload, before the server first answered */
  resuming: boolean;
  /** the last try didn't reach the server: finds wait here */
  offline: boolean;
  /** the room is gone (a week with nobody in it), or was switched off */
  closed: boolean;
  /** for useGame: the board everyone shares, with what was found on it */
  shared: SharedGame | null;
  create: (name: string) => Promise<void>;
  join: (code: string, name: string) => Promise<void>;
  /** rejects, still in, when the server can't be told: words could be waiting for it */
  leave: () => Promise<void>;
  /** to their own board and back, with their place in the room kept */
  stepOut: () => void;
  stepIn: () => void;
  /** a new board for everyone in the room, in place of the one of `round`: if someone
      already moved on from it, only what the room is on now */
  next: (round: number) => Promise<void>;
}

const isFull = (r: Room | RoomPoll): r is Room => "code" in r;

export function useRoom(): RoomControl {
  const [seat, setSeatState] = useState<Seat | null>(() => {
    const s = read<Seat>(ROOM_KEY);
    return s && s.code === invited ? { ...s, away: false } : s;        // its link: straight to its board
  });
  const [room, setRoom] = useState<Room | null>(null);
  const [waiting, setWaitingState] = useState<Waiting | null>(() => read<Waiting>(WAITING_KEY));
  const [tried, setTried] = useState(false);
  const [offline, setOffline] = useState(false);
  const [closed, setClosed] = useState(false);
  // readable at once, between renders
  const seatRef = useRef(seat);
  const roomRef = useRef(room);
  const waitingRef = useRef(waiting);
  const pollNow = useRef(() => {});
  const leaving = useRef(false);

  const setSeat = useCallback((s: Seat | null) => { seatRef.current = s; write(ROOM_KEY, s); setSeatState(s); }, []);
  const setWaiting = useCallback((w: Waiting | null) => {
    waitingRef.current = w && w.found.length ? w : null;
    write(WAITING_KEY, waitingRef.current);
    setWaitingState(waitingRef.current);
  }, []);

  /** The server's word on the room. Answers can cross: an older one changes nothing. */
  const take = useCallback((r: Room | RoomPoll) => {
    const had = roomRef.current;
    if (isFull(r)) {
      if (seatRef.current?.code !== r.code) return;             // left meanwhile
      if (had && had.code === r.code && r.rev < had.rev) return;
      roomRef.current = r;
      const w = waitingRef.current;
      if (w && (w.code !== r.code || w.round < r.round)) setWaiting(null);
    } else if (had && had.rev === r.rev) {
      if (had.online.join() === r.online.join()) return;
      roomRef.current = { ...had, online: r.online };
    }
    setRoom(roomRef.current);
  }, [setWaiting]);

  const drop = useCallback(() => {
    setSeat(null);
    setWaiting(null);
    roomRef.current = null;
    setRoom(null);
    setOffline(false);
  }, [setSeat, setWaiting]);

  const code = seat?.code;
  useEffect(() => {
    if (!code) return;
    let live = true, busy = false, again = false, fails = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ask = async () => {
      const w = waitingRef.current;
      if (w && w.code === code) {
        const r = await api.rooms.found(playerId(), code, w.round, w.found.map(f => f.w));
        // what was sent is settled, kept or not; what was found since then still waits
        const sent = new Set(w.found.map(f => f.w)), now = waitingRef.current;
        if (live) {
          take(r);
          if (now && now.round === w.round) setWaiting({ ...now, found: now.found.filter(f => !sent.has(f.w)) });
        }
        return;
      }
      const r = await api.rooms.get(playerId(), code, roomRef.current?.rev);
      if (live) take(r);
    };

    const tick = async () => {
      clearTimeout(timer);
      if (busy) { again = true; return; }
      busy = true;
      again = false;
      try {
        await ask();
        fails = 0;
        if (live) setOffline(false);
      } catch (e) {
        if (!live) return;
        const why = e instanceof ApiError ? e : null;
        if (why?.status === 404) { setClosed(true); drop(); return; }
        if (sessionEnded(e)) { endSession(); return; }
        // they left, from another device
        if (why?.detail === "left" && !leaving.current) { drop(); return; }
        fails++;
        // in the room under another id until a login just now: take the seat again
        if (why?.status === 403 && leaving.current) return;
        if (why?.status === 403 && seatRef.current) {
          await api.rooms.join(playerId(), code, seatRef.current.name).then(r => { if (live) take(r); }, () => {});
        } else setOffline(true);
      } finally {
        busy = false;
        if (live) {
          setTried(true);
          if (again && !fails) tick();
          // out of sight it stops: coming back asks at once
          else if (document.visibilityState === "visible") {
            const r = roomRef.current, every = r?.online.some(id => id !== r.me) ? TOGETHER : EVERY;
            timer = setTimeout(tick, Math.min(every * 2 ** fails, SLOWEST));
          }
        }
      }
    };
    const wake = () => { if (document.visibilityState === "visible") tick(); };
    pollNow.current = tick;
    tick();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      live = false;
      pollNow.current = () => {};
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [code, take, drop, setWaiting]);

  // another tab of theirs left the room, or went to another one: this one goes along
  useEffect(() => {
    const follow = (e: StorageEvent) => {
      if (e.key !== ROOM_KEY || !seatRef.current) return;
      const s = read<Seat>(ROOM_KEY);
      if (s?.code === seatRef.current.code) return;
      seatRef.current = s && { ...s, away: seatRef.current.away };
      waitingRef.current = s && read<Waiting>(WAITING_KEY);
      roomRef.current = null;
      setSeatState(seatRef.current);
      setWaitingState(waitingRef.current);
      setRoom(null);
      setOffline(false);
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, []);

  const enter = useCallback((r: Room, name: string) => {
    const old = seatRef.current;
    if (old && old.code !== r.code) api.rooms.leave(playerId(), old.code).catch(() => {});
    write(NAME_KEY, name);
    if (waitingRef.current?.code !== r.code) setWaiting(null);
    if (old?.code !== r.code) roomRef.current = null;
    setClosed(false);
    setSeat({ code: r.code, name });
    take(r);
  }, [setSeat, setWaiting, take]);

  const create = useCallback(async (name: string) => enter(await api.rooms.create(playerId(), name), name), [enter]);
  const join = useCallback(async (c: string, name: string) => enter(await api.rooms.join(playerId(), c, name), name), [enter]);
  const next = useCallback(async (round: number) => {
    const r = roomRef.current;
    if (r) take(await api.rooms.next(playerId(), r.code, round));
  }, [take]);
  const leave = useCallback(async () => {
    const s = seatRef.current, w = waitingRef.current;
    if (!s) return;
    leaving.current = true;
    try {
      // the last finds first: once out, they wouldn't be taken
      if (w && w.code === s.code) await api.rooms.found(playerId(), s.code, w.round, w.found.map(f => f.w));
      await api.rooms.leave(playerId(), s.code);
    } catch (e) {
      // out already, or no such room any more: nothing to wait for
      if (!(e instanceof ApiError && (e.status === 403 || e.status === 404))) throw e;
    } finally {
      leaving.current = false;
    }
    drop();
  }, [drop]);
  const step = useCallback((away: boolean) => {
    if (seatRef.current) setSeat({ ...seatRef.current, away });
    pollNow.current();
  }, [setSeat]);
  const stepOut = useCallback(() => step(true), [step]);
  const stepIn = useCallback(() => step(false), [step]);

  const roomCode = room?.code, round = room?.round, me = room?.me;
  const key = roomCode && round ? `${roomCode}:${round}` : null;
  const progress = useMemo((): DayProgress => {
    const got = room?.found ?? [], known = new Set(got.map(f => f.w));
    const mine = waiting && waiting.code === roomCode && waiting.round === round ? waiting.found : [];
    return { found: [...got, ...mine.filter(f => !known.has(f.w))], rot: 0 };
  }, [room?.found, waiting, roomCode, round]);
  const progressRef = useRef(progress);
  progressRef.current = progress;

  const save = useCallback((p: DayProgress) => {
    const r = roomRef.current;
    if (!r || `${r.code}:${r.round}` !== key) return;            // the room moved on to another board
    const w = waitingRef.current, held = w && w.code === r.code && w.round === r.round ? w.found : [];
    const known = new Set([...r.found, ...held].map(f => f.w));
    const add = p.found.filter(f => !known.has(f.w));
    if (!add.length) return;                                     // only turned
    setWaiting({ code: r.code, round: r.round, found: [...held, ...add.map(f => ({ ...f, by: me ?? undefined }))] });
    pollNow.current();
  }, [key, me, setWaiting]);

  const players = room?.players;
  const finder = useCallback((by: number | undefined) => {
    const p = by === undefined || by === me ? undefined : players?.find(p => p.id === by);
    return p ? { name: p.name, hue: roomHue(p.id) } : null;
  }, [players, me]);

  const board = room?.board, away = !!seat?.away;
  const shared = useMemo((): SharedGame | null =>
    (key && board && !away ? { key, board, progress, store: { load: () => progressRef.current, save }, finder } : null),
  [key, board, away, progress, save, finder]);

  return { room, seated: !!seat, resuming: !!seat && !away && !room && !tried, offline, closed, shared,
    create, join, leave, stepOut, stepIn, next };
}
