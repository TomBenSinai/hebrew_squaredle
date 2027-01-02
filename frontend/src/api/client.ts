import type {
  AdminDay, AdminRooms, AdminStats, AuthInfo, CellCounts, CheckResult, DayProgress, DaysResponse, DayStats, Definition, FoundWord, GiftResult, Leaderboard,
  PublicBoard, Room, RoomPoll, User, WordChoice,
} from "./types";

export class ApiError extends Error {
  /** `detail` is the server's short reason when it gave one, e.g. "too_many" */
  constructor(public status: number, message: string, public detail?: string) {
    super(message);
  }
}

type Headers = Record<string, string>;

async function request<T>(path: string, init: RequestInit & { headers?: Headers } = {}): Promise<T> {
  const res = await fetch("/api" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { detail?: unknown } | null;
    throw new ApiError(res.status, `${init.method ?? "GET"} ${path}: ${res.status}`,
      typeof body?.detail === "string" ? body.detail : undefined);
  }
  return res.json() as Promise<T>;
}

const post = <T>(path: string, body: unknown, headers?: Headers) =>
  request<T>(path, { method: "POST", body: JSON.stringify(body), headers });

export const api = {
  days: () => request<DaysResponse>("/days"),
  board: (date: string) => request<PublicBoard>(`/boards/${date}`),
  /** path: cell indexes on the stored (unrotated) board */
  check: (date: string, path: number[]) => post<CheckResult>(`/boards/${date}/check`, { path }),
  /** wrong guesses, for the admin's count; keepalive: it's also sent as the page goes away */
  misses: (date: string, paths: number[][]) =>
    request<{ ok: true }>(`/boards/${date}/misses`, { method: "POST", body: JSON.stringify({ paths }), keepalive: true }),
  /** a word that's missing (the swipe that spelled it), or one that shouldn't be there */
  report: (date: string, what: ({ path: number[] } | { word: string }) & { note: string; thank: boolean }) =>
    post<{ ok: true }>(`/boards/${date}/reports`, what),
  liveCells: (date: string, found: string[]) =>
    post<CellCounts>(`/boards/${date}/live-cells`, { found }),
  /** the day's free word: the reveal slot picked (n, at), or any one */
  gift: (player: string, date: string, found: string[], slot?: { n: number; at: number }) =>
    post<GiftResult>(`/boards/${date}/gift`, { found, ...slot }, { "X-Player-Id": player }),
  define: (word: string, signal?: AbortSignal) =>
    request<Definition>(`/define/${encodeURIComponent(word)}`, { signal }),
  /** the player id only places an anonymous player; logged in, the session does */
  /** how everyone did on the day, for the progress bar */
  stats: (date: string) => request<DayStats>(`/leaderboard/${date}/stats`, { cache: "no-store" }),
  leaderboard: (date: string, player: string, signal?: AbortSignal) =>
    request<Leaderboard>(`/leaderboard/${date}`, { headers: { "X-Player-Id": player }, signal, cache: "no-store" }),

  /** The session is an HttpOnly cookie: the browser sends it by itself. */
  auth: {
    me: () => request<AuthInfo>("/auth/me", { cache: "no-store" }),
    /** Not fetched: the page goes there, and Google sends it back to /?login=... */
    googleStart: "/api/auth/google/start",
    emailStart: (email: string) => post<{ ok: true }>("/auth/email/start", { email }),
    emailVerify: (token: string) => post<{ user: User; newAccount: boolean }>("/auth/email/verify", { token }),
    /** Move this browser's anonymous progress into the account. */
    claim: (player: string) => post<{ moved: string[] }>("/auth/claim", {}, { "X-Player-Id": player }),
    /** null takes the player off the leaderboard; a `real` name may be shared, a nickname is unique */
    setNickname: (nickname: string | null, real = false) =>
      request<{ nickname: string | null; real: boolean }>("/auth/nickname", { method: "PUT", body: JSON.stringify({ nickname, real }) }),
    /** whether their Google photo shows on the leaderboard */
    setShowPicture: (show: boolean) =>
      request<{ showPicture: boolean }>("/auth/picture", { method: "PUT", body: JSON.stringify({ show }) }),
    thanksSeen: (words: string[]) => post<{ ok: true }>("/auth/thanks/seen", { words }),
    logout: () => post<{ ok: true }>("/auth/logout", {}),
    deleteAccount: () => request<{ ok: true }>("/auth/me", { method: "DELETE", body: "{}" }),
  },

  /** shared boards; the player id works as it does for progress */
  rooms: {
    create: (player: string, name: string) => post<Room>("/rooms", { name }, { "X-Player-Id": player }),
    join: (player: string, code: string, name: string) =>
      post<Room>(`/rooms/${code}/join`, { name }, { "X-Player-Id": player }),
    /** with the `rev` already here, only who's online when nothing is new */
    get: (player: string, code: string, rev?: number) =>
      request<Room | RoomPoll>(`/rooms/${code}${rev === undefined ? "" : `?rev=${rev}`}`,
        { headers: { "X-Player-Id": player }, cache: "no-store" }),
    found: (player: string, code: string, round: number, words: string[]) =>
      post<Room>(`/rooms/${code}/found`, { round, words }, { "X-Player-Id": player }),
    next: (player: string, code: string, round: number) =>
      post<Room>(`/rooms/${code}/next`, { round }, { "X-Player-Id": player }),
    leave: (player: string, code: string) => post<{ ok: true }>(`/rooms/${code}/leave`, {}, { "X-Player-Id": player }),
  },

  /** the admin's session only; 404 for everyone else */
  admin: {
    stats: (days: number, mini: boolean) =>
      request<AdminStats>(`/admin/stats?days=${days}&mini=${mini}`, { cache: "no-store" }),
    rooms: (days: number) => request<AdminRooms>(`/admin/rooms?days=${days}`, { cache: "no-store" }),
    /** thanks everyone known to have reported the word */
    thank: (word: string, kind: "missing" | "odd") => post<{ thanked: number }>("/admin/thank", { word, kind }),
    /** the answer on words players miss; null takes it back */
    choose: (words: string[], choice: WordChoice | null) => post<{ ok: true }>("/admin/words", { words, choice }),
    day: (id: string) => request<AdminDay>(`/admin/day/${id}`, { cache: "no-store" }),
  },

  progress: {
    all: (player: string) =>
      request<Record<string, DayProgress>>("/progress", { headers: { "X-Player-Id": player } }),
    put: (player: string, date: string, found: FoundWord[], rot: number) =>
      request<DayProgress>(`/progress/${date}`, {
        method: "PUT",
        body: JSON.stringify({ found, rot }),
        headers: { "X-Player-Id": player },
      }),
  },
};
