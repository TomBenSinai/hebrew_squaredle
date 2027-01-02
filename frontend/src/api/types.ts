/** Shapes of the backend's JSON (backend/app/main.py). */

export interface DaySummary {
  date: string;
  number: number;
  shapeName: string;
  theme: string | null;
  /** the day's look, from its theme (styles/skins.css); missing from older APIs */
  skin?: Skin | null;
  mainTotal: number;
  mainLetters: number;
}

export interface DaysResponse {
  today: string;
  days: DaySummary[];
  /** today's ריבועוני ("mini-<date>"), for logged-in players; null with none made (missing from older APIs) */
  mini?: string | null;
  /** the shelter boards ("mamad-<n>"), in order; empty when they're off (missing from older APIs) */
  mamad?: DaySummary[];
  /** boards can be shared: one room, one code (backend/app/rooms.py; missing from older APIs) */
  rooms?: boolean;
}

/** A shared board, as this player sees it. */
export interface Room {
  code: string;
  /** goes up with anything new */
  rev: number;
  /** 1 and on: the room's boards, one after another */
  round: number;
  /** the board's id, "together-..." */
  board: string;
  /** which of `players` is this one */
  me: number | null;
  players: RoomPlayer[];
  /** those in it right now */
  online: number[];
  /** in the order found; `by` is whoever was first */
  found: FoundWord[];
}

export interface RoomPlayer {
  id: number;
  name: string;
  /** false: they left, and what they found stays */
  here: boolean;
  /** found on this board */
  main: number;
  bonus: number;
  /** on all the room's boards together */
  ever: { main: number; bonus: number };
}

/** The answer when nothing changed since the `rev` asked with. */
export type RoomPoll = Pick<Room, "rev" | "online">;

export interface PublicBoard extends DaySummary {
  letters: string;
  mask: string[];
  groups: { length: number; total: number }[];
  bonusTotal: number;
  themeTotal: number;
  /** the day gives each player one free main word (Hanukkah's דמי חנוכה); missing from older APIs */
  gift?: boolean;
  /** the words hashed, for checking swipes locally (lib/answers.ts); missing from older APIs */
  salt?: string;
  answers?: Answer[];
}

/** The day's free word, from POST /boards/{date}/gift. */
export type GiftResult = Extract<CheckResult, { word: string }> & {
  /** this player had it already (another device, or a tap that went twice) */
  again: boolean;
};

export interface Skin {
  name: string;
  /** which day of a holiday, e.g. how many Hanukkah candles burn */
  day?: number;
}

export interface Answer {
  h: string;
  d: string;
}

export type Category = "main" | "bonus";

export type CheckResult =
  | { status: Category; word: string; points: number; theme: boolean }
  | { status: "not_a_word" | "too_short" | "bad_path" };

/** A main word not found yet, spelled out only at its ends. */
export interface Reveal {
  /** how many letters it has */
  n: number;
  /** the letters shown at its start */
  pre: string;
  /** the letters shown at its end, the last one in final form ("" when none) */
  post: string;
  /** how many of its group's main words, found or not, come before it by a-b
   *  (missing from an API older than it) */
  at?: number;
}

/** What the server tells the player about the main words not found yet. */
export interface CellCounts {
  /** cells some of them still use */
  cells: number[];
  /** how many start at each cell; only sent once that hint is unlocked */
  starts?: number[];
  /** how many pass through each cell; only sent once that hint is unlocked */
  uses?: number[];
  /** each of them part-spelled; only sent once that hint is unlocked */
  reveals?: Reveal[];
}

export interface FoundWord {
  w: string;
  cat: Category;
  theme?: boolean;
  /** given, not found: the day's דמי חנוכה (kept on this device only) */
  gift?: boolean;
  /** on a shared board: the player in the room who found it (RoomPlayer.id) */
  by?: number;
}

export interface DayProgress {
  found: FoundWord[];
  rot: number;
}

export interface MilogSense {
  text: string;
  examples: string[];
}

export interface MilogEntry {
  title: string;
  info: string;
  senses: MilogSense[];
}

export interface Definition {
  word: string;
  url: string;
  entries: MilogEntry[];
}

export interface User {
  name: string;
  email: string | null;
  /** the name the leaderboard shows; null: not on it */
  nickname: string | null;
  /** that name is their real one (first and last), which others may share; else a nickname, unique */
  nicknameReal: boolean;
  /** Google's photo of them (null for an email login) */
  picture: string | null;
  /** the photo shows next to their name on the leaderboard */
  showPicture: boolean;
  /** words they reported that we thank them for, until they've seen it (only from /auth/me) */
  thanks?: string[];
  /** only sent to the admin: links to the panel (src/admin/) */
  admin?: true;
}

export interface AuthInfo {
  /** the ways to log in the server offers (neither: login is hidden) */
  providers: { google: boolean; email: boolean };
  user: User | null;
  /** this login made the account, so what this device played goes into it */
  newAccount: boolean;
}

/** One listed player's row (backend/app/leaderboard.py). */
export interface Ranked {
  /** place, shared by equal rows */
  rank: number;
  name: string;
  /** their photo, if they have one and show it */
  picture?: string | null;
  /** this row is the asking player's */
  me: boolean;
  /** achievements shown beside the name, by name (features/Award.tsx) */
  badges?: string[];
  /** the words they were thanked for: ones they said were missing, or odd */
  helped?: Helped;
}

export type Helped = Partial<Record<"missing" | "odd", string[]>>;

/** The asking player, listed or not, placed among the listed. */
export interface MyPlace {
  rank: number;
  listed: boolean;
}

export interface DayRow { main: number; bonus: number; done: boolean }
export interface StreakRow { streak: number; days: number }
/** boards completed on their own day: how many, and the current run of days */
export interface DoneRow { total: number; streak: number }

export interface Ranking<Row> {
  /** listed players with a row */
  players: number;
  top: (Ranked & Row)[];
  me: (MyPlace & Row) | null;
}

export interface Leaderboard {
  day: Ranking<DayRow> & { date: string; mainTotal: number };
  streaks: Ranking<StreakRow>;
  /** boards completed, ranked by the total */
  done: Ranking<DoneRow>;
  /** the same, ranked by the current run (players without one left out) */
  doneStreaks: Ranking<DoneRow>;
}

/** Everyone's average on a day, counted on the day itself; no names, no counts.
 *  null while too few have played. */
export interface DayStats {
  avgWords: number | null;
  /** average share of the main letters found, 0..1 (the progress bar's measure) */
  avgFraction: number | null;
}

/** The admin panel's numbers (backend/app/admin.py). Shares are 0..1, null with nothing to count. */
export interface AdminDayRow {
  id: string;
  date: string;
  shape: string;
  theme: string | null;
  mainTotal: number;
  /** found a main word on the day itself */
  players: number;
  users: number;
  guests: number;
  newPlayers: number;
  done: number;
  words: number;
  avgShare: number | null;
  /** played it only later, from the archive; null when that can't be told */
  later: number | null;
}

export interface AdminWord { w: string; found: number }
export interface AdminSeenWord extends AdminWord { seen: number }

/** a wrong guess: how often it was tried, and on how many boards */
export interface AdminMiss { w: string; tries: number; boards: number }

export type WordChoice = "main" | "bonus" | "no";

/** a real word the game lacks that many tried, of the `seen` players who had it on a board;
 *  `rare`: a valid but hardly used form, else it's in use but not in the dictionary */
export interface AdminCandidate { w: string; tries: number; seen: number; share: number; rare: boolean }

/** a word players reported; `main`: it's a main word (else bonus); `notes`: why, newest first;
 *  `by`: the accounts that agreed to be known, to thank them */
export interface AdminReport extends AdminMiss {
  main: boolean;
  notes: string[];
  /** for a missing word: the admin's answer; "in": it's in the game by now */
  choice?: WordChoice | "in" | null;
  by: { name: string | null; email: string | null; thanked: boolean }[];
}

export interface AdminStats {
  today: string;
  /** the first day with numbers */
  since: string;
  mini: boolean;
  /** oldest first */
  series: AdminDayRow[];
  /** today's players, unnamed, furthest first */
  crowd: { user: boolean; share: number }[];
  active: Record<"week" | "month", { players: number; users: number }>;
  retention: Record<"day" | "week", { of: number; back: number }>;
  accounts: { total: number; today: number; week: number; listed: number; active: number; google: number; email: number };
  words: Record<"most" | "hardest" | "bonus", AdminSeenWord[]>;
  misses: AdminMiss[];
  /** reported in the range, on a board of any age; `odd` leaves today's board out */
  reports: Record<"missing" | "odd", AdminReport[]>;
  /** wait for the admin's answer, most tried first */
  candidates: AdminCandidate[];
  /** accepted, and not in the game yet */
  accepted: { w: string; choice: WordChoice }[];
  /** each player counts once a day; "IL/Haifa", "US", or "" when unknown */
  places: { place: string; n: number }[];
}

/** the shared boards, each counted on the day it was opened */
export interface AdminRooms {
  today: string;
  since: string;
  /** in a room at this moment */
  now: { rooms: number; players: number };
  /** rooms by how many found a word in them: 1, 2... and the last is that many or more */
  sizes: number[];
  /** oldest first, a row for every day */
  series: {
    date: string; opened: number;
    /** someone found a word; `together`: two or more did */
    played: number; together: number;
    players: number; users: number; guests: number;
    /** rounds with a word found, and those with every main word found */
    boards: number; done: number;
    words: number;
  }[];
}

export interface AdminDay {
  id: string;
  date: string;
  today: boolean;
  shape: string;
  theme: string | null;
  prev: string | null;
  next: string | null;
  /** the admin solved this board: its words spoil nothing */
  solved: boolean;
  /** archive play included */
  players: number;
  users: number;
  /** players by share of the main words: ten steps of 10%, then all of them */
  spread: number[];
  finishedOnDay: number;
  firstFinish: { name: string | null; user: boolean; at: string } | null;
  /** every main word, most found first */
  main: AdminWord[];
  /** the bonus words someone found */
  bonus: AdminWord[];
  bonusTotal: number;
  firstWords: AdminWord[];
  misses: AdminMiss[];
}
