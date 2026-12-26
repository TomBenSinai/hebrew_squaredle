import { api } from "../api/client";
import { norm } from "../lib/hebrew";

/**
 * Words the player reported: missing from the game, or odd ones that shouldn't
 * be in it. The server counts them with no player (beside them, who to thank, if
 * the player agreed), so it's this device that remembers, and sends each word once.
 */
export type ReportKind = "missing" | "odd";

const KEY = "ribuon:reported";
const KEEP = 500;                                   // the oldest go first
const id = (kind: ReportKind, word: string) => `${kind}:${norm(word)}`;

function read(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}
const sent = new Set(read());

export const hasReported = (kind: ReportKind, word: string) => sent.has(id(kind, word));

/** What the player is reporting: a missing word comes with its swipe, on the stored board. */
export type ReportTarget =
  | { kind: "odd"; date: string; word: string }
  | { kind: "missing"; date: string; word: string; path: number[] };

export const NOTE_MAX = 200;                        // ReportIn in backend/app/main.py

/** Rejects when it didn't reach the server. `thank`: keep the account with it, to be thanked. */
export async function sendReport(t: ReportTarget, note: string, thank: boolean) {
  await api.report(t.date, { ...(t.kind === "missing" ? { path: t.path } : { word: t.word }), note, thank });
  remember(t.kind, t.word);
}

function remember(kind: ReportKind, word: string) {
  sent.add(id(kind, word));
  try { localStorage.setItem(KEY, JSON.stringify([...sent].slice(-KEEP))); } catch { /* private mode etc. */ }
}
