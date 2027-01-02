/**
 * A shared board: everyone in the room plays the same one (backend/app/rooms.py).
 * Its board is "together-<n>", from the pack of that name in backend/app/boards.py.
 */
export const isTogether = (id: string) => id.startsWith("together-");

/** The digits of a code, as typed or pasted (spaces, a whole link...). */
export const codeDigits = (s: string) => (/[?&]room=(\d{5})/.exec(s)?.[1] ?? s.replace(/\D/g, "")).slice(0, CODE_LEN);
export const CODE_LEN = 5;
export const MAX_NAME = 20;

export const inviteLink = (code: string) => `${window.location.origin}/?room=${code}`;
export const inviteText = (code: string) => `בואו נשחק ביחד ריבועון! הקוד: ${code}\n${inviteLink(code)}`;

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
