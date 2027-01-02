import type { CSSProperties } from "react";
import type { DayProgress, DaySummary } from "../api/types";
import { Modal, ProgressBar, SheetBody } from "../components";
import { IsraelFlag } from "../components/IsraelFlag";
import { MAMAD_SLOGAN } from "../lib/mamad";
import { letterFraction } from "../lib/scoring";
import "./Mamad.css";

/** The line under the header, while the shelter boards are on: the flag, the message, and the way in. */
export function MamadStrip({ count, onOpen }: { count: number; onOpen: () => void }) {
  return (
    <button type="button" className="mamadstrip" onClick={onOpen}>
      <IsraelFlag />
      <b>{MAMAD_SLOGAN}</b>
      <span className="mamadgo">{count} לוחות לממ״ד</span>
    </button>
  );
}

/** The shelter boards, with how far this player got on each. */
export function MamadModal({ open, onClose, boards, current, progress, onPick }: {
  open: boolean;
  onClose: () => void;
  boards: DaySummary[];
  current: string;
  progress: Record<string, DayProgress>;
  onPick: (id: string) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} sheetClassName="mamadcard"
      title={<span className="mamadtitle"><IsraelFlag />{MAMAD_SLOGAN}</span>}>
      <SheetBody>
        <p className="mamadlead">{boards.length} לוחות גדולים, 5 על 5, להעביר איתם את הזמן בממ״ד.</p>
        <div className="mamadgrid">
          {boards.map((b, i) => {
            const found = progress[b.date]?.found ?? [];
            const n = found.filter(f => f.cat === "main").length, done = n >= b.mainTotal;
            return (
              <button key={b.date} type="button" style={{ "--i": i } as CSSProperties}
                className={"mamadtile" + (b.date === current ? " current" : "") + (done ? " done" : "")}
                aria-label={`לוח ${b.number}, ${done ? "הושלם" : `${n} מתוך ${b.mainTotal} מילים`}`}
                aria-current={b.date === current || undefined} onClick={() => onPick(b.date)}>
                <b>{b.number}</b>
                <span className="mamadcount">{done ? "הושלם ✓" : `${n}/${b.mainTotal}`}</span>
                <ProgressBar variant="slim" value={100 * letterFraction(found, b.mainLetters)} />
              </button>
            );
          })}
        </div>
        <p className="mamadfine">הלוחות נטענים מראש, אז אפשר להמשיך לשחק גם בלי קליטה, כל עוד הדף פתוח.</p>
        <p className="mamadfine">נשארים במרחב המוגן עד להודעה של פיקוד העורף שאפשר לצאת.</p>
      </SheetBody>
    </Modal>
  );
}
