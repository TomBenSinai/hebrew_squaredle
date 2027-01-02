/**
 * A shared board: everyone in the room plays the same one (backend/app/rooms.py).
 * Its board is "together-x...", made for it (backend/app/make_boards.py), or "together-<n>",
 * a stored one.
 */
export const isTogether = (id: string) => id.startsWith("together-");

/** The digits of a code, as typed or pasted (spaces, a whole link...). */
export const codeDigits = (s: string) => (/[?&]room=(\d{5})/.exec(s)?.[1] ?? s.replace(/\D/g, "")).slice(0, CODE_LEN);
export const CODE_LEN = 5;
export const MAX_NAME = 20;

export const inviteLink = (code: string) => `${window.location.origin}/?room=${code}`;
export const inviteText = (code: string) => `בואו נשחק ביחד ריבועון! הקוד: ${code}\n${inviteLink(code)}`;

/** A colour for each player in a room, by their number there: neighbours never look alike. */
const HUES = [240, 20, 140, 310, 50, 195, 350, 275];
export const roomHue = (id: number) => HUES[(id - 1) % HUES.length];

/**
 * Logging in leaves the page (Google) or waits for an email. The room card they
 * left for it, and the code they came with, are kept so the way back leads there.
 */
const LOGIN_KEY = "ribuon:room-login";          // {code, at}
const LOGIN_FOR = 20 * 60_000;                  // an email link is good for 15 minutes
export function leaveForLogin(code: string | null) {
  try { localStorage.setItem(LOGIN_KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* private mode etc. */ }
}
export function backFromLogin(): { code: string | null } | null {
  try {
    const left = JSON.parse(localStorage.getItem(LOGIN_KEY) ?? "null") as { code: string | null; at: number } | null;
    return left && Date.now() - left.at < LOGIN_FOR ? { code: left.code } : null;
  } catch { return null; }
}
export function forgetLogin() {
  try { localStorage.removeItem(LOGIN_KEY); } catch { /* private mode etc. */ }
}

/**
 * The code of the link this page was opened with, if any. Read once, as the
 * module loads, and taken off the address: a reload, or a bookmark, isn't an invitation.
 */
export const invited: string | null = (() => {
  const url = new URL(window.location.href);
  const raw = url.searchParams.get("room");
  if (raw === null) return null;
  url.searchParams.delete("room");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  return /^\d{5}$/.test(raw) ? raw : null;
})();
