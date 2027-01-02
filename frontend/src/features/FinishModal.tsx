import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { api } from "../api/client";
import type { DayRow, Leaderboard, MyPlace, PublicBoard, Ranked, User } from "../api/types";
import { Button, Modal, SheetBody, ShareIcon, TrophyIcon } from "../components";
import { playerId, progressStore } from "../state/progressStore";
import { countText } from "../lib/scoring";
import { Avatar } from "./Avatar";
import { Hanukkiah } from "./Hanukkiah";
import { NIGHTS } from "../lib/hanukkah";
import { IsraelFlag } from "../components/IsraelFlag";
import { MAMAD_SLOGAN } from "../lib/mamad";
import "./FinishModal.css";
import "./LeaderboardModal.css";

interface Props {
  open: boolean;
  onClose: () => void;
  board: PublicBoard;
  bonus: number;
  /** finished on the board's own day: it counts for the leaderboard */
  isToday: boolean;
  user: User | null;
  /** undefined: no leaderboard (login is off) */
  onLeaders?: () => void;
  onAccount: () => void;
  /** share the result (opens the share sheet) */
  onShare: () => void;
  /** the board is ריבועוני (no number, no leaderboard) */
  mini?: boolean;
  /** a Hanukkah board: which of the eight (by day) this player has solved */
  hanukkah?: number[];
  /** a shelter board: opens the list of them, for the next one */
  onMamad?: () => void;
  /** a shared board: everyone finished it together */
  room?: { players: ReactNode; onNext: () => void };
}

const CONFETTI = 30;
const COLORS = ["var(--amber-fill)", "var(--cobalt)", "var(--hint-sort)", "var(--hint-reveal)",
  "var(--hint-starts)", "var(--hint-uses)"];

/**
 * The board is solved: a shower of the board's own letters, what the player
 * found, and on today's board their place and streak.
 */
export function FinishModal({ open, onClose, board, bonus, isToday, user, onLeaders, onAccount, onShare, mini, hanukkah, onMamad, room }: Props) {
  const [lead, setLead] = useState<Leaderboard | null>(null);
  // a flag, not the callback: the parent makes a new one each render, which would refetch
  const hasLeaders = !!onLeaders;

  useEffect(() => {
    if (!open || !isToday || !hasLeaders) return;
    const ctl = new AbortController();
    setLead(null);
    // the last word first, so the place counts it
    progressStore.sync().catch(() => {})
      .then(() => api.leaderboard(board.date, playerId(), ctl.signal))
      .then(setLead, () => {});
    return () => ctl.abort();
  }, [open, isToday, board.date, hasLeaders]);

  // spread over the card by the golden angle: looks random, renders the same each time
  const confetti = useMemo(() => Array.from({ length: CONFETTI }, (_, i) => ({
    letter: board.letters[i % board.letters.length],
    style: {
      "--x": `${(i * 61.8) % 100}%`,
      "--d": `${(i * 37) % 600}ms`,
      "--t": `${1600 + (i * 53) % 900}ms`,
      "--r": `${((i * 97) % 360) - 180}deg`,
      "--c": COLORS[i % COLORS.length],
    } as CSSProperties,
  })), [board.letters]);

  // the last fetch was for today's board: an archive board doesn't get its place or streak
  const shown = isToday ? lead : null;
  const me = shown?.day.me;
  const streak = shown?.streaks.me?.streak ?? 0;
  // the main words are done, the bonus words aren't: say the board isn't over
  const bonusLeft = Math.max(board.bonusTotal - bonus, 0);
  // finished today, but not on the list: say where they'd be, and how to get there
  const missed = isToday && me && !me.listed ? me : null;
  return (
    <Modal open={open} onClose={onClose} sheetClassName="finishcard" layer={30}
      title={<span className="finishtitle"><span className="finishtrophy"><TrophyIcon /></span>
        <span>{room ? "סיימתם את הלוח ביחד!" : mini ? "סיימתם את הריבועוני!" : `סיימתם את לוח ${board.number}!`} <span className="finishcheer">כל הכבוד :)</span></span></span>}>
      {open && (
        <div className="confetti" aria-hidden="true">
          {confetti.map((c, i) => <span key={i} style={c.style}>{c.letter}</span>)}
        </div>
      )}
      <SheetBody className="finishbody">
        {/* the result as it will be shared, and the one tap that shares it */}
        <button type="button" className="finishshare" onClick={onShare}>
          <span className="finishstats">
            <Stat value={board.mainTotal} label="מילים" />
            {bonus > 0 && <Stat value={`+${bonus}`} label="בונוס" bonus />}
            {me?.listed && <Stat value={me.rank} label="מקום היום" lit={me.rank <= 3} />}
            {streak > 1 && <Stat value={streak} label="ימים ברצף" />}
          </span>
          <span className="finishsharecta"><ShareIcon />שתפו את התוצאה</span>
        </button>

        {onMamad && <p className="finishmamad"><IsraelFlag />{MAMAD_SLOGAN}</p>}

        {room && <div className="finishroom">{room.players}</div>}

        {hanukkah && <EightCandles solved={hanukkah} listed={!!user?.nickname} />}

        {board.bonusTotal > 0 && (bonusLeft > 0
          ? <p className="finishbonus">
              {bonusLeft === 1 ? "נשארה עוד מילת בונוס אחת" : <>נשארו עוד <b>{countText(bonusLeft)}</b> מילות בונוס</>}
              {" · "}<button type="button" className="linkish" onClick={onClose}>להמשיך לחפש</button>
            </p>
          : <p className="finishbonus all">ומצאתם גם את כל מילות הבונוס!</p>)}

        {missed && shown && (
          <div className="finishmissed">
            <p className="finishwould">המקום שלכם בטבלה שמור</p>
            <ol className="finishpeek leadlist" aria-label="טבלת המובילים של היום">
              {peek(shown.day.top, missed).map((r, i) => r === "me"
                ? <li key="me" className="leadrow ghost me">
                    <span className="leadrank">{missed.rank}</span>
                    <span className="leadwho"><span className="avatar sm empty" aria-hidden="true" />
                      <span className="leadname">אתם <span className="leadtag">כאן הייתם</span></span></span>
                    <span className="leadscore">
                      {missed.done ? <b>הושלם ✓</b> : <><b>{missed.main}</b>/{board.mainTotal}</>}
                      {missed.bonus > 0 && <span className="leadbonus">+{missed.bonus}</span>}
                    </span>
                  </li>
                : r === "gap"
                ? <li key="gap" className="leadgap" aria-hidden="true">⋯</li>
                : <li key={i} className="leadrow">
                    <span className="leadrank">{r.rank}</span>
                    <span className="leadwho"><Avatar name={r.name} picture={r.picture} /><bdi className="leadname">{r.name}</bdi></span>
                    <span className="leadscore">
                      {r.done ? <b>הושלם ✓</b> : <><b>{r.main}</b>/{board.mainTotal}</>}
                      {r.bonus > 0 && <span className="leadbonus">+{r.bonus}</span>}
                    </span>
                  </li>)}
            </ol>
            <Button onClick={onAccount}>{user ? "הוספת השם שלי" : "להתחבר ולהופיע בטבלה"}</Button>
          </div>
        )}
        {!isToday && !room && <p className="finishfine">{onMamad ? "לוחות הממ״ד" : "לוחות מהארכיון"} לא נכנסים לטבלת המובילים, אבל הם נשמרים אצלכם.</p>}

        <div className="finishactions">
          {room && <Button variant="primary" onClick={room.onNext}>לוח חדש לכולם</Button>}
          {onMamad && <Button onClick={onMamad}>ללוח הבא</Button>}
          {!missed && isToday && onLeaders && <Button onClick={onLeaders}>לטבלת המובילים</Button>}
          {missed
            ? <button type="button" className="linkish finishlater" onClick={onClose}>אולי אחר כך</button>
            : <Button onClick={onClose}>{room || onMamad || (isToday && onLeaders) ? "סגירה" : "יופי"}</Button>}
        </div>
      </SheetBody>
    </Modal>
  );
}

/**
 * שמונה נרות: each Hanukkah board solved lights its own candle. All eight
 * earn the badge, shown beside the name on the leaderboard too.
 */
function EightCandles({ solved, listed }: { solved: number[]; listed: boolean }) {
  const n = solved.length, all = n >= NIGHTS;
  return (
    <div className={"finishcandles" + (all ? " all" : "")}>
      <Hanukkiah lit={solved} className="finishlamp"
        label={all ? "כל שמונת הנרות דולקים" : `${n} מתוך ${NIGHTS} נרות דולקים`} />
      <p>
        {all
          ? <><b>שמונה נרות!</b> השלמתם את כל {NIGHTS} לוחות החנוכה. נס גדול היה פה!{" "}
            {listed ? "האות שלכם מופיע ליד השם בטבלת המובילים." : "התחברו והוסיפו את השם שלכם, והאות יופיע לידו בטבלת המובילים."}</>
          : <><b>הדלקתם {n === 1 ? "נר אחד" : `${n} נרות`} מתוך {NIGHTS}</b>. כל לוח חנוכה שמסיימים מדליק נר, ומי שמשלים את כל
            ה־{NIGHTS} מקבל אות מיוחד. לוחות שפספסתם מחכים בארכיון.</>}
      </p>
    </div>
  );
}

function Stat({ value, label, bonus, lit }: { value: number | string; label: string; bonus?: boolean; lit?: boolean }) {
  return (
    <span className={"finishstat" + (bonus ? " bonus" : "") + (lit ? " lit" : "")}>
      <b dir="ltr">{value}</b>
      <span>{label}</span>
    </span>
  );
}

/**
 * A peek at today's list around the player's place: the row ahead of them,
 * their own (pencilled in), and the row behind. Below the rows sent, a gap
 * before their own, as on the full list.
 */
function peek(top: (Ranked & DayRow)[], me: MyPlace): ((Ranked & DayRow) | "me" | "gap")[] {
  const at = top.filter(r => r.rank < me.rank).length;
  const ahead = top.slice(Math.max(at - 1, 0), at);
  const gap = at === top.length && at > 0 && top[at - 1].rank + 1 < me.rank;
  return [...ahead, ...(gap ? ["gap" as const] : []), "me" as const, ...top.slice(at, at + 1)];
}
