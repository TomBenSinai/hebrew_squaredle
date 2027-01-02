import type { CSSProperties } from "react";
import type { DayProgress, DaySummary } from "../api/types";
import { Button, Modal, ProgressBar, SheetBody } from "../components";
import { IsraelFlag } from "../components/IsraelFlag";
import { MAMAD_SLOGAN } from "../lib/mamad";
import { letterFraction } from "../lib/scoring";
import "./Mamad.css";

/**
 * The line under the header, while the shelter boards are on: the flag, the message,
 * and the way in. `onDaily`: on a shelter board, also the way back to the day's board.
 */
export function MamadStrip({ onOpen, onDaily, room }: {
  /** undefined: no shelter boards now */
  onOpen?: () => void;
  onDaily?: () => void;
  /** to the shared board: back to the one they're in, or to open or join one */
  room?: { seated: boolean; onClick: () => void };
}) {
  const open = onOpen && (
    <button type="button" className={"mamadstrip" + (onDaily ? " in" : "")} onClick={onOpen}>
      <IsraelFlag />
      <b>{MAMAD_SLOGAN}</b>
      <span className="mamadgo">לוחות ממ״ד</span>
    </button>
  );
  // one button beside it: on a shelter board, the way back to the day's
  const beside = onDaily ? { text: "ללוח היומי", onClick: onDaily }
    : room && { text: room.seated ? "ללוח המשותף" : "לוח משותף", onClick: room.onClick };
  if (!beside) return open || null;
  return (
    <div className="mamadbar">
      {open}
      <button type="button" className="mamadback" onClick={beside.onClick}>{beside.text}</button>
    </div>
  );
}

/** What the game says to everyone who comes in, once, while the shelter boards are on. */
export function MamadWelcome({ open, onClose, onBoards, onRoom }: {
  open: boolean; onClose: () => void; onBoards: () => void;
  /** undefined: shared boards are off */
  onRoom?: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} sheetClassName="mamadcard"
      title={<span className="mamadtitle"><IsraelFlag />{MAMAD_SLOGAN}</span>}>
      <SheetBody className="mamadwelcome">
        <p>בזמנים אלו ריבועון כאן כדי להעביר לכם את הזמן בממ״ד. הוספנו לוחות מיוחדים, בכל מיני צורות.</p>
        {onRoom && <p><b>חדש:</b> לוח משותף, למשחק ביחד עם כל יושבי הממ״ד. פותחים לוח, והשאר מצטרפים עם הקוד.</p>}
        <p>שמרו על עצמכם, ומאחלים לכולנו זמנים שקטים.</p>
        <div className="mamadactions">
          {onRoom && <Button variant="primary" onClick={onRoom}>ללוח משותף</Button>}
          <Button variant={onRoom ? "default" : "primary"} onClick={onBoards}>ללוחות הממ״ד</Button>
          <button type="button" className="linkish" onClick={onClose}>ללוח היומי</button>
        </div>
      </SheetBody>
    </Modal>
  );
}

/** The shelter boards, with how far this player got on each. */
export function MamadModal({ open, onClose, boards, current, progress, onPick, onDaily, onRoom }: {
  open: boolean;
  onClose: () => void;
  boards: DaySummary[];
  current: string;
  progress: Record<string, DayProgress>;
  onPick: (id: string) => void;
  /** on a shelter board: back to the day's board */
  onDaily?: () => void;
  /** undefined: shared boards are off */
  onRoom?: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} sheetClassName="mamadcard"
      title={<span className="mamadtitle"><IsraelFlag />{MAMAD_SLOGAN}</span>}>
      <SheetBody>
        {onRoom && (
          <button type="button" className="mamadroom" onClick={onRoom}>
            <b>לוח משותף</b>
            <span>משחקים ביחד עם כל מי שבממ״ד, עם קוד</span>
          </button>
        )}
        <p className="mamadlead">לוחות מיוחדים, בכל מיני צורות, להעביר איתם את הזמן בממ״ד.</p>
        <div className="mamadgrid">
          {boards.map((b, i) => {
            const found = progress[b.date]?.found ?? [];
            const n = found.filter(f => f.cat === "main").length, done = n >= b.mainTotal;
            return (
              <button key={b.date} type="button" style={{ "--i": i } as CSSProperties}
                className={"mamadtile" + (b.date === current ? " current" : "") + (done ? " done" : "")}
                aria-label={`לוח ${b.number}, ${b.shapeName || "ריבוע"}, ${done ? "הושלם" : `${n} מתוך ${b.mainTotal} מילים`}`}
                aria-current={b.date === current || undefined} onClick={() => onPick(b.date)}>
                <b>{b.number}</b>
                <span className="mamadshape">{b.shapeName || "ריבוע"}</span>
                <span className="mamadcount">{done ? "הושלם ✓" : `${n}/${b.mainTotal}`}</span>
                <ProgressBar variant="slim" value={100 * letterFraction(found, b.mainLetters)} />
              </button>
            );
          })}
        </div>
        {onDaily && <Button className="mamaddaily" onClick={onDaily}>חזרה ללוח היומי</Button>}
        <p className="mamadfine">הלוחות נטענים מראש, אז אפשר להמשיך לשחק גם בלי קליטה, כל עוד הדף פתוח.</p>
        <p className="mamadfine">נשארים במרחב המוגן עד להודעה של פיקוד העורף שאפשר לצאת.</p>
      </SheetBody>
    </Modal>
  );
}
