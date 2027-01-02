import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { ApiError } from "../api/client";
import type { Room, RoomPlayer } from "../api/types";
import { Button, Modal, SheetBody, ShareIcon } from "../components";
import { codeDigits, CODE_LEN, inviteText, MAX_NAME, roomHue } from "../lib/together";
import { keepRoomName, lastRoomName, type RoomControl } from "../state/useRoom";
import { Avatar } from "./Avatar";
import "./LeaderboardModal.css";
import "./Mamad.css";
import "./Room.css";

type Scope = "board" | "all";

/** The game's table, whoever found most first: on this board, or on all the room's
    boards. The same words and bonus share a place; nothing found yet, no place. */
function ranked(room: Room, scope: Scope) {
  const rows = room.players
    .map(p => ({ p, ...(scope === "all" ? p.ever : { main: p.main, bonus: p.bonus }) }))
    .filter(r => r.p.here || r.main + r.bonus > 0)
    .sort((a, b) => b.main - a.main || b.bonus - a.bonus || a.p.id - b.p.id);
  return rows.map(r => ({
    ...r, rank: r.main + r.bonus > 0 ? 1 + rows.findIndex(o => o.main === r.main && o.bonus === r.bonus) : null,
  }));
}

const FACES = 4;

/**
 * Under the header, in a room: its code for whoever comes late, the last word one
 * of the others found, and who's here. Opens the room's card.
 */
export function RoomStrip({ room, offline, solved, onOpen }: {
  room: Room; offline: boolean; solved: boolean; onOpen: () => void;
}) {
  const here = room.players.filter(p => p.here && (room.online.includes(p.id) || p.id === room.me));
  const last = room.found.findLast(f => f.by !== room.me);
  const who = last && room.players.find(p => p.id === last.by);
  return (
    <button type="button" className="mamadstrip roomstrip" onClick={onOpen}
      aria-label={`לוח משותף, קוד ${room.code}, ${here.length === 1 ? "רק אתם כאן" : `${here.length} משחקים`}`}>
      <span className="roomcode">קוד <b dir="ltr">{room.code}</b></span>
      <span className="roomlast" aria-live="polite">
        {offline ? "אין קליטה, ממשיכים לשחק"
          : solved ? "סיימתם! ללוח חדש"
          : last ? <span key={last.w} className="roomnews"><bdi>{who?.name ?? "מישהו"}</bdi>: <b>{last.w}</b></span>
          : here.length === 1 ? "הזמינו את כולם" : "מתחילים!"}
      </span>
      <span className="roomfaces" aria-hidden="true">
        {here.slice(0, FACES).map(p => (
          // keyed by their last word: the face of whoever found it hops, each time
          <span key={p.id === last?.by ? `${p.id}:${last.w}` : p.id} className={p.id === last?.by ? "roomhop" : undefined}>
            <Avatar name={p.name} size="xs" hue={roomHue(p.id)} />
          </span>
        ))}
        {here.length > FACES && <span className="roommore" dir="ltr">+{here.length - FACES}</span>}
      </span>
    </button>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  control: RoomControl;
  /** the code of the link the player came with */
  invite: string | null;
  /** to offer before they've picked a name here */
  name: string;
  /** the board's main words, and whether they're all found: a new board then needs no second thought */
  total: number;
  solved: boolean;
  /** they opened a room of their own: the invitation is off */
  onCreated: () => void;
  onWord: (word: string) => void;
  /** opening a room takes an account; playing in one is only better with it */
  loggedIn: boolean;
  /** undefined: login is off, and so is opening rooms */
  onLogin?: () => void;
  /** they left this card to log in, and just did */
  back: boolean;
}

/** The room's card: the way in, and once in, its code, its players, and a new board. */
export function RoomModal({ open, onClose, control, invite, name, total, solved, onCreated, onWord, loggedIn, onLogin, back }: Props) {
  const { room } = control;
  return (
    <Modal open={open} onClose={onClose} sheetClassName="mamadcard roomcard" title="לוח משותף">
      <SheetBody>
        {/* in one room, with a link to another: the link is what they came for */}
        {room && (!invite || invite === room.code)
          ? <Inside room={room} control={control} open={open} onClose={onClose} total={total} solved={solved} onWord={onWord}
              onLogin={loggedIn ? undefined : onLogin} />
          : <Enter control={control} invite={invite} name={name} onJoined={onClose} onCreated={onCreated}
              loggedIn={loggedIn} onLogin={onLogin} back={back} />}
      </SheetBody>
    </Modal>
  );
}

const WHY: Record<string, string> = {
  no_room: "אין לוח עם הקוד הזה. בדקו שוב את הספרות.",
  room_full: "הלוח הזה מלא.",
  bad_name: "השם הזה לא מתאים, נסו אחר.",
  too_many: "יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.",
  rooms_off: "הלוחות המשותפים סגורים כרגע.",
  login_required: "כדי לפתוח לוח משותף צריך להתחבר.",
  no_boards: "הלוח הבא עוד לא מוכן. נסו שוב בעוד רגע.",
  session_ended: "ההתחברות שלכם הסתיימה. רעננו את הדף והתחברו שוב.",
};
const reason = (e: unknown) => (e instanceof ApiError && e.detail && WHY[e.detail]) || "אין חיבור לשרת. נסו שוב בעוד רגע.";

function Enter({ control, invite, name: suggested, onJoined, onCreated, loggedIn, onLogin, back }: {
  control: RoomControl; invite: string | null; name: string; onJoined: () => void; onCreated: () => void;
} & Pick<Props, "loggedIn" | "onLogin" | "back">) {
  const [name, setName] = useState(() => (lastRoomName() || suggested).slice(0, MAX_NAME));
  const [code, setCode] = useState(invite ?? "");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const go = async (what: "create" | "join") => {
    if (busy) return;
    if (!name.trim()) {
      setError("קודם כתבו את השם שלכם.");
      nameRef.current?.focus();
      return;
    }
    setBusy(what);
    setError(null);
    try {
      // whoever opens a room stays on its card, where the code is
      if (what === "create") { await control.create(name.trim()); onCreated(); }
      else { await control.join(code, name.trim()); onJoined(); }
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(null);
    }
  };
  const login = onLogin && (() => { if (name.trim()) keepRoomName(name.trim()); onLogin(); });
  const submit = (e: FormEvent) => { e.preventDefault(); if (code.length === CODE_LEN) go("join"); };

  return (
    <form className="roomenter" onSubmit={submit} noValidate>
      <p className="mamadlead">
        {invite ? "הזמינו אתכם לשחק ביחד. כתבו שם ויוצאים לדרך."
          : "משחקים ביחד על אותו לוח, כל אחד ואחת מהטלפון. מילה שמישהו מוצא נרשמת לכולם."}
      </p>
      {back && <p className="roomclosed" role="status">{invite ? "התחברתם. אפשר להיכנס ללוח." : "התחברתם. עכשיו אפשר לפתוח לוח משותף."}</p>}
      {control.closed && <p className="roomclosed">הלוח המשותף שהייתם בו נסגר.</p>}
      <label className="roomfield">
        <span>השם שלכם</span>
        <input ref={nameRef} className="roominput" value={name} maxLength={MAX_NAME} autoComplete="given-name" enterKeyHint="next"
          onChange={e => { setName(e.target.value); setError(null); }} />
      </label>
      <label className="roomfield">
        <span>קוד של לוח</span>
        <span className="roomjoin">
          <input className="roominput code" dir="ltr" inputMode="numeric" autoComplete="off" placeholder={"0".repeat(CODE_LEN)}
            value={code} onChange={e => { setCode(codeDigits(e.target.value)); setError(null); }} />
          <Button type="submit" variant={invite || code ? "primary" : "default"} disabled={code.length !== CODE_LEN || !!busy}>
            {busy === "join" ? "נכנסים…" : "כניסה"}
          </Button>
        </span>
      </label>
      {error && <p className="roomerror" role="alert">{error}</p>}
      {/* invited without an account: they can log in first, and opening a room isn't what they came for */}
      {!loggedIn && login && invite && <LoginTip onLogin={login} />}
      {(loggedIn || (login && !invite)) && <>
        <div className="roomor"><span>אין לכם קוד?</span></div>
        {loggedIn
          ? <Button className="roomnew" variant={invite || code ? "default" : "primary"} disabled={!!busy} onClick={() => go("create")}>
              {busy === "create" ? "פותחים…" : "פתיחת לוח משותף"}
            </Button>
          : <div className="roomlogin">
              <Button className="roomnew" variant={code ? "default" : "primary"} disabled={!!busy} onClick={login}>
                התחברות ופתיחת לוח
              </Button>
              <p className="mamadfine">כדי לפתוח לוח צריך חשבון. עם קוד אפשר לשחק גם בלי, אבל מומלץ להתחבר: המקום והמילים שלכם בלוח יישמרו.</p>
            </div>}
      </>}
      <p className="mamadfine">השם שלכם מוצג רק למי שנמצא איתכם בלוח.</p>
    </form>
  );
}

/** Playing without an account is fine; what one adds. */
function LoginTip({ onLogin }: { onLogin: () => void }) {
  return (
    <p className="roomtip">
      <span><b>מומלץ להתחבר.</b> המקום והמילים שלכם בלוח יישמרו בחשבון, ותוכלו להמשיך מכל מכשיר. אפשר לשחק גם בלי.</span>
      <button type="button" className="linkish" onClick={onLogin}>התחברות</button>
    </p>
  );
}

function Inside({ room, control, open, onClose, total, solved, onWord, onLogin }: {
  room: Room; control: RoomControl; open: boolean; onClose: () => void;
} & Pick<Props, "total" | "solved" | "onWord" | "onLogin">) {
  const [copied, setCopied] = useState(false);
  // both end something for someone: a second tap confirms
  const [asking, setAsking] = useState<"next" | "leave" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!open) { setAsking(null); setError(null); setCopied(false); } }, [open]);
  // someone else moved on first: the question was about a board that's gone
  useEffect(() => setAsking(a => (a === "next" ? null : a)), [room.round]);

  const invite = async () => {
    const text = inviteText(room.code);
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;    // closed the sheet
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch { setError("לא הצלחנו להעתיק. הכתיבו את הקוד."); }
  };
  const act = async (what: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await what(); onClose(); } catch (e) { setError(reason(e)); } finally { setBusy(false); }
  };
  const next = () => act(() => control.next(room.round));

  return (
    <div className="roominside">
      <div className="roombig">
        <span>הקוד להצטרפות</span>
        <b dir="ltr" aria-label={[...room.code].join(" ")}>{room.code}</b>
        <Button variant="primary" onClick={invite}><ShareIcon />{copied ? "הועתק" : "שליחת הזמנה"}</Button>
      </div>
      <RoomPlayers room={room} total={total} onWord={onWord} />
      {onLogin && <LoginTip onLogin={onLogin} />}
      {error && <p className="roomerror" role="alert">{error}</p>}
      {asking ? (
        <div className="roomask" role="group">
          <p>{asking === "next" ? "הלוח יתחלף לכל מי שמשחק איתכם. להמשיך?"
            : "לצאת מהלוח המשותף? אפשר לחזור עם אותו קוד."}</p>
          <div className="roomactions">
            <Button variant="primary" disabled={busy} onClick={() => (asking === "next" ? next() : act(control.leave))}>
              {asking === "next" ? "כן, לוח חדש" : "יציאה"}
            </Button>
            <Button onClick={() => setAsking(null)}>ביטול</Button>
          </div>
        </div>
      ) : (
        <div className="roomactions">
          <Button variant={solved ? "primary" : "default"} disabled={busy} onClick={() => (solved ? next() : setAsking("next"))}>לוח חדש</Button>
          <Button onClick={() => setAsking("leave")}>יציאה</Button>
        </div>
      )}
    </div>
  );
}

/** The game's table, in a card of its own: what the trophy opens while in a room. */
export function RoomTable({ room, total, open, onClose, onWord }: {
  room: Room | null; total: number; open: boolean; onClose: () => void; onWord: (word: string) => void;
}) {
  return (
    <Modal open={open && !!room} onClose={onClose} sheetClassName="mamadcard roomcard" title="טבלת המשחק">
      <SheetBody>
        {room && <div className="roominside"><RoomPlayers key={room.code} room={room} total={total} start="all" onWord={onWord} /></div>}
      </SheetBody>
    </Modal>
  );
}

/**
 * The table of this game: everyone by what they found, their share of it all, and each
 * one's words under their name. From the second board on, also over all of them together.
 */
export function RoomPlayers({ room, total, start = "board", onWord }: {
  room: Room;
  /** the board's main words */
  total: number;
  /** what it opens on, once there's more than one board */
  start?: Scope;
  /** tap a word for its definition; without it the words are plain text */
  onWord?: (word: string) => void;
}) {
  const [opened, setOpened] = useState<number | null>(null);
  const [picked, setPicked] = useState<Scope>(start);
  const scope = room.round > 1 ? picked : "board";
  const rows = ranked(room, scope);
  const sum = (kind: "main" | "bonus") => room.players.reduce((n, p) => n + p.ever[kind], 0);
  const main = scope === "all" ? sum("main") : room.found.filter(f => f.cat === "main").length;
  const bonus = scope === "all" ? sum("bonus") : room.found.length - main;
  const tab = (to: Scope, text: string) => (
    <button type="button" role="tab" aria-selected={scope === to} className={"leadtab" + (scope === to ? " on" : "")}
      onClick={() => setPicked(to)}>{text}</button>
  );
  return (
    <section className="roomstats" aria-label="מי מצא מה">
      {room.round > 1 && (
        <div className="leadtabs roomtabs" role="tablist" aria-label="טבלה">
          {tab("board", "הלוח הזה")}{tab("all", "כל הלוחות")}
        </div>
      )}
      <p className="roomsum">
        <b>{scope === "all" ? "מי מצא כמה" : "מי מצא מה"}</b>
        <span>{scope === "all" ? `${main} מילים ב־${room.round} לוחות` : `${main} מתוך ${total} מילים`}{bonus > 0 && <span className="roombonus">{bonus === 1 ? "בונוס אחד" : `${bonus} בונוס`}</span>}</span>
      </p>
      <div className="roomshare" aria-hidden="true">
        {rows.filter(r => r.main > 0).map(r => (
          <span key={r.p.id} style={{ "--hue": roomHue(r.p.id), flexGrow: r.main } as CSSProperties} />
        ))}
        {(scope === "all" ? main === 0 : total > main) && <i style={{ flexGrow: Math.max(total - main, 1) }} />}
      </div>
      <ul className="roomlist">
        {rows.map(({ p, main, bonus, rank }) => {
          const away = !p.here || (p.id !== room.me && !room.online.includes(p.id));
          // (the words are this board's: the others' aren't kept here)
          const any = scope === "board" && main + bonus > 0, open = any && opened === p.id;
          return (
            <li key={p.id} className={away ? "away" : undefined}>
              <button type="button" className="roomrow" aria-expanded={any ? open : undefined} disabled={!any}
                onClick={() => setOpened(open ? null : p.id)}>
                <span className={"roomrank" + (rank === 1 ? " first" : "")} aria-label={rank ? `מקום ${rank}` : undefined}>{rank}</span>
                <Avatar name={p.name} hue={roomHue(p.id)} />
                <span className="roomwho"><bdi>{p.name}</bdi>{p.id === room.me && <small>אתם</small>}{away && <small>לא כאן כרגע</small>}</span>
                <span className="roomcount"><b>{main}</b>{bonus > 0 && <span className="roombonus" dir="ltr">+{bonus}</span>}</span>
                {scope === "board" && <Chevron />}
              </button>
              {open && <PlayerWords room={room} player={p} onWord={onWord} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PlayerWords({ room, player, onWord }: { room: Room; player: RoomPlayer; onWord?: (word: string) => void }) {
  const words = room.found.filter(f => f.by === player.id);
  const longest = words.reduce((a, f) => (f.w.length > a.length ? f.w : a), "");
  return (
    <div className="roomwords">
      <ul>
        {words.map(f => (
          <li key={f.w} className={f.cat === "bonus" ? "bonus" : undefined}>
            {onWord ? <button type="button" title="הגדרה" onClick={() => onWord(f.w)}>{f.w}</button> : f.w}
          </li>
        ))}
      </ul>
      {words.length > 1 && <p>הכי ארוכה: <b>{longest}</b></p>}
    </div>
  );
}

/** Points down; turned over while the words are open. */
function Chevron() {
  return (
    <svg className="roomchev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M6 9.5 12 15.5l6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
