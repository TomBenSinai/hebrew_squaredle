import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { api } from "../api/client";
import type { DayRow, DoneRow, Leaderboard, MyPlace, Ranked, StreakRow, User } from "../api/types";
import { Button, GridIcon, Loader, Modal, SheetBody } from "../components";
import { playerId, progressStore } from "../state/progressStore";
import { Avatar } from "./Avatar";
import { AwardBadge, AwardModal, type ShownAward } from "./Award";
import "./LeaderboardModal.css";

interface Props {
  open: boolean;
  onClose: () => void;
  /** today's date: the day's ranking is today's */
  date: string;
  /** today's ריבועוני ("mini-<date>"), when this player can see it: then the card has both games */
  mini?: string | null;
  /** which game it opens on: the one being played */
  startMini?: boolean;
  user: User | null;
  /** opens the account card, to log in or pick a nickname */
  onAccount: () => void;
}

type Tab = "day" | "streaks" | "done";
/** what השלמות is ranked by */
type DoneSort = "total" | "streak";

/**
 * Today's ranking, the streaks and the boards completed. Lists only players who picked a nickname;
 * everyone else sees their own place in it too. Only play on a board's own day counts.
 */
export function LeaderboardModal({ open, onClose, date, mini, startMini, user, onAccount }: Props) {
  const [tab, setTab] = useState<Tab>("day");
  const [doneBy, setDoneBy] = useState<DoneSort>("total");
  // the game picked in the card; until one is, the game being played. Cleared
  // on closing, so the next opening starts there again, and fetches only that
  const [picked, setGame] = useState<"daily" | "mini" | null>(null);
  useEffect(() => { if (!open) setGame(null); }, [open]);
  const game = picked ?? (startMini && mini ? "mini" : "daily");
  const [data, setData] = useState<Leaderboard | null>(null);
  const [failed, setFailed] = useState(false);
  const board = game === "mini" && mini ? mini : date;

  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    setFailed(false);
    setData(null);
    // send the words found so far first, so the player's own row is current
    progressStore.sync().catch(() => {})
      .then(() => api.leaderboard(board, playerId(), ctl.signal))
      .then(setData, () => { if (!ctl.signal.aborted) setFailed(true); });
    return () => ctl.abort();
  }, [open, board, user?.nickname, user?.nicknameReal, user?.showPicture]);

  const [award, setAward] = useState<ShownAward | null>(null);
  const part = data?.[tab === "done" && doneBy === "streak" ? "doneStreaks" : tab];
  const hasRows = !!part && (part.top.length > 0 || !!part.me);
  return <>
    <Modal open={open} onClose={onClose} title="טבלת המובילים" sheetClassName="leadcard">
      <SheetBody className="leadbody">
        {mini && (
          <div className="leadgames" role="tablist" aria-label="משחק">
            <button type="button" role="tab" aria-selected={game === "daily"}
              className={"leadgame" + (game === "daily" ? " on" : "")} onClick={() => setGame("daily")}>
              <GridIcon n={4} />ריבועון
            </button>
            <button type="button" role="tab" aria-selected={game === "mini"}
              className={"leadgame mini" + (game === "mini" ? " on" : "")} onClick={() => setGame("mini")}>
              <GridIcon n={3} />ריבועוני
            </button>
          </div>
        )}
        <div className="leadtabs" role="tablist" aria-label="טבלה">
          <TabButton on={tab === "day"} onClick={() => setTab("day")}>היום</TabButton>
          <TabButton on={tab === "streaks"} onClick={() => setTab("streaks")}>רצפים</TabButton>
          <TabButton on={tab === "done"} onClick={() => setTab("done")}>השלמות</TabButton>
        </div>
        <p className="leadfine">
          {tab === "day"
            ? "לפי מספר המילים, ואז מילות הבונוס. בתיקו: מי שסיים ראשון."
            : tab === "done"
            ? "לוחות שמצאתם בהם את כל המילים, ביום של הלוח."
            : game === "mini"
            ? "ימים ברצף שבהם מצאתם מילה בריבועוני של אותו יום."
            : "ימים ברצף שבהם מצאתם מילה בלוח של אותו יום. משחק בארכיון לא נספר."}
        </p>

        {failed && !data && <p className="leadempty">אין חיבור לשרת. נסו שוב בעוד רגע.</p>}
        {!failed && !data && <div className="leadempty"><Loader /></div>}
        {/* the columns' names, and the way to rank by either */}
        {data && tab === "done" && data.done && (data.done.top.length > 0 || data.done.me) && (
          <div className="leadcols" role="group" aria-label="דירוג לפי">
            <SortButton on={doneBy === "total"} onClick={() => setDoneBy("total")}>סה״כ</SortButton>
            <SortButton on={doneBy === "streak"} onClick={() => setDoneBy("streak")}>ברצף</SortButton>
          </div>
        )}
        {data && part && (hasRows
          ? <ol className={"leadlist" + (tab === "done" ? " done" : "")} role="tabpanel">
              {withMe(part.top, part.me, user).map((r, k) => r === GAP
                ? <li key="gap" className="leadgap" aria-hidden="true">⋯</li>
                : <Row key={k} row={r} index={k} onAward={setAward}>{tab === "day"
                    ? <DayScore row={r as Ranked & DayRow} total={data.day.mainTotal} />
                    : tab === "done"
                    ? <DoneScore row={r as Ranked & DoneRow} by={doneBy} />
                    : <StreakScore row={r as Ranked & StreakRow} />}
                  </Row>)}
            </ol>
          : <p className="leadempty" role="tabpanel">
              {tab === "day" ? "עוד אף אחד לא בטבלה היום. אולי אתם הראשונים?"
                : tab === "done" && doneBy === "total" ? "עוד אף אחד לא השלים לוח. אולי אתם הראשונים?"
                : "עוד אין רצפים בטבלה."}
            </p>)}

        {data && !user?.nickname && <JoinHint user={user} onAccount={onAccount} />}
      </SheetBody>
    </Modal>
    <AwardModal shown={award} onClose={() => setAward(null)} />
  </>;
}

function TabButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="tab" aria-selected={on} className={"leadtab" + (on ? " on" : "")} onClick={onClick}>
      {children}
    </button>
  );
}

function SortButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} className={"leadsort" + (on ? " on" : "")} onClick={onClick}>
      {children}
    </button>
  );
}

/** A list row; `ghost` is the player's own place while they aren't listed. */
type ListRow = Ranked & { ghost?: boolean };
const GAP = "gap" as const;

/**
 * The listed rows with the player's own row put in where it belongs, when the
 * list doesn't already show it: after everyone ahead of them, or at the end
 * after a gap when they rank below the rows shown. A listed row with their own
 * place number comes after them: their place counts only the rows ahead, so
 * that row is level with them or behind.
 */
function withMe(top: Ranked[], me: MyPlace | null, user: User | null): (ListRow | typeof GAP)[] {
  if (!me || top.some(r => r.me)) return top;
  const row: ListRow = { ...me, name: user?.nickname ?? "", picture: user?.showPicture ? user.picture : null,
    me: true, ghost: !me.listed };
  const at = top.filter(r => r.rank < me.rank).length;
  if (at === top.length && top.length && top[top.length - 1].rank + 1 < me.rank) return [...top, GAP, row];
  return [...top.slice(0, at), row, ...top.slice(at)];
}

function Row({ row, index, onAward, children }:
  { row: ListRow; index: number; onAward: (a: ShownAward) => void; children: ReactNode }) {
  return (
    <li className={"leadrow" + (row.me ? " me" : "") + (row.ghost ? " ghost" : "") + (row.rank <= 3 ? ` p${row.rank}` : "")}
      style={{ "--i": Math.min(index, 16) } as CSSProperties}>
      <span className="leadrank">{row.rank}</span>
      <span className="leadwho">
        {row.ghost
          ? <><span className="avatar sm empty" aria-hidden="true" />
              <span className="leadname">אתם <span className="leadtag">כאן הייתם</span></span></>
          : <><Avatar name={row.name} picture={row.picture} /><bdi className="leadname">{row.name}</bdi>
              <AwardBadge badges={row.badges} helped={row.helped} name={row.name} onOpen={onAward} /></>}
      </span>
      <span className="leadscore">{children}</span>
    </li>
  );
}

function DayScore({ row, total }: { row: DayRow; total: number }) {
  return (
    <span className="leadday">
      {row.done ? <b className="leaddone" role="img" aria-label="הושלם" title="הושלם">✓</b>
        : <span><b>{row.main}</b>/{total}</span>}
      {row.bonus > 0 && <span className="leadbonus" dir="ltr">+{row.bonus}</span>}
    </span>
  );
}

function StreakScore({ row }: { row: StreakRow }) {
  return <><b>{row.streak}</b> {row.streak === 1 ? "יום" : "ימים"}</>;
}

/** Two numbers under their column's name; the one ranked by stands out. */
function DoneScore({ row, by }: { row: DoneRow; by: DoneSort }) {
  return (
    <span className="leadnums">
      <span className={by === "total" ? "on" : undefined}>{row.total}</span>
      <span className={by === "streak" ? "on" : undefined}>{row.streak || "–"}</span>
    </span>
  );
}

/** How to get on the list, for a player who isn't on it. */
function JoinHint({ user, onAccount }: { user: User | null; onAccount: () => void }) {
  return (
    <div className="leadjoin">
      <p className="leadfine">
        {user ? "הוסיפו את השם שלכם בכרטיס החשבון כדי להופיע בטבלה." : "התחברו והוסיפו את השם שלכם כדי להופיע בטבלה."}
      </p>
      <Button variant="primary" onClick={onAccount}>{user ? "הוספת השם שלי" : "התחברות"}</Button>
    </div>
  );
}
