import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Helped } from "../api/types";
import { Button, Modal } from "../components";
import { Hanukkiah } from "./Hanukkiah";
import "./Award.css";

/** The awards by the server's names for them (backend/app/achievements.py). */
export type AwardName = "hanukkah" | "words";

/** מילה טובה: a speech bubble with a heart in it. */
export function WordsEmblem({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.2c5.2 0 9.2 3.3 9.2 7.7s-4 7.7-9.2 7.7c-1 0-2-.1-2.9-.4L4.7 20.8l.9-4.3C3.8 15.1 2.8 13.1 2.8 10.9c0-4.4 4-7.7 9.2-7.7Z"
        fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M12 15.2c-2.6-1.7-4.2-3.2-4.2-5a2.2 2.2 0 0 1 4.2-.9 2.2 2.2 0 0 1 4.2.9c0 1.8-1.6 3.3-4.2 5Z" fill="currentColor" />
    </svg>
  );
}

const AWARDS: Record<AwardName, { title: string; emblem: ReactNode; how: string; about: ReactNode }> = {
  hanukkah: {
    title: "שמונה נרות",
    emblem: <Hanukkiah lit={8} decorative />,
    how: "פרס על פתרון כל שמונת לוחות החנוכה, עד המילה האחרונה.",
    about: (
      <p>בחנוכה חוגגים את ניצחון המכבים ואת חנוכת בית המקדש מחדש. לפי המסורת נמצא שם פך שמן קטן שהספיק ליום אחד,
        ודלק שמונה ימים. לכן מדליקים שמונה נרות, ובכל ערב מוסיפים עוד אחד.</p>
    ),
  },
  words: {
    title: "מילה טובה",
    emblem: <WordsEmblem />,
    how: "פרס על הצעה שעזרה לשפר את המשחק.",
    about: <p>גם לכם חסרה מילה, או שמצאתם אחת מוזרה? דווחו לנו עליה, ואולי הפרס הבא שלכם.</p>,
  },
};

/** What they said of the words, as the card puts it. */
const HELPED: ["missing" | "odd", string][] = [["missing", "הצעות להוספה"], ["odd", "הערות על מילים"]];

const isAward = (b: string): b is AwardName => b in AWARDS;

/**
 * A player's awards after their name: one medal, and how many more there are, so the
 * name keeps its room however many they have. Opens the card, which has them all.
 */
export function AwardBadge({ badges, helped, name, onOpen }:
  { badges?: string[]; helped?: Helped; name: string; onOpen: (a: ShownAward) => void }) {
  const all = badges?.filter(isAward) ?? [];
  if (!all.length) return null;
  const titles = all.map(b => AWARDS[b].title).join(", ");
  return (
    <button type="button" className="awardbadge" title={titles}
      aria-label={`${all.length === 1 ? "הפרס" : "הפרסים"} של ${name}: ${titles}`}
      onClick={() => onOpen({ award: all[0], all, name, helped })}>
      {AWARDS[all[0]].emblem}
      {all.length > 1 && <span className="awardmore" dir="ltr">+{all.length - 1}</span>}
    </button>
  );
}

export interface ShownAward {
  award: AwardName;
  /** every award they have, to go between in the card */
  all?: AwardName[];
  /** whose it is */
  name?: string;
  /** the words מילה טובה was given for */
  helped?: Helped;
  /** just given to this player, for these words */
  thanks?: string[];
}

/** An award up close: its medal rolls in (and again at a tap), and what it's for. */
export function AwardModal({ shown, onClose }: { shown: ShownAward | null; onClose: () => void }) {
  // keep the card's content while it animates closed
  const last = useRef<ShownAward | null>(null);
  if (shown) last.current = shown;
  const [rolls, setRolls] = useState(0);
  // the one picked in the card, for a player with several; each opening starts at the first
  const [picked, setPicked] = useState<AwardName | null>(null);
  useEffect(() => { if (shown) setPicked(null); }, [shown]);
  const s = last.current;
  const award = s && (picked ?? s.award);
  const a = award && AWARDS[award];
  return (
    <Modal open={!!shown} onClose={onClose} title={s?.thanks ? "תודה!" : a?.title ?? ""} sheetClassName="awardcard" layer={30}>
      {s && a && (
        <div className="awardbody">
          <button type="button" className={`awardstage ${award}`} aria-label="לגלגל שוב" onClick={() => setRolls(n => n + 1)}>
            <span key={`${award}${rolls}`} className="awardcoin">{a.emblem}</span>
          </button>
          {s.all && s.all.length > 1 && (
            <div className="awardpick" role="group" aria-label="הפרסים">
              {s.all.map(b => (
                <button key={b} type="button" aria-pressed={b === award} onClick={() => setPicked(b)}>
                  {AWARDS[b].emblem}{AWARDS[b].title}
                </button>
              ))}
            </div>
          )}
          {s.thanks ? <>
            <p className="awardhow">{s.thanks.length === 1 ? "המילה שדיווחתם עליה עזרה" : "המילים שדיווחתם עליהן עזרו"} לנו
              לשפר את המשחק: <b>{s.thanks.join(", ")}</b>.</p>
            <p>קיבלתם את הפרס <b>{a.title}</b>. הוא מופיע ליד השם שלכם בטבלת המובילים, אם הוספתם אותו לטבלה.</p>
          </> : <>
            {s.name && <p className="awardwho">הפרס של <bdi>{s.name}</bdi></p>}
            <p className="awardhow">{a.how}</p>
            {award === "words" && s.helped && (
              <dl className="awardwords">
                {HELPED.map(([kind, said]) => s.helped![kind] && (
                  <div key={kind}><dt>{said}</dt><dd>{s.helped![kind]!.map(w => <b key={w}>{w}</b>)}</dd></div>
                ))}
              </dl>
            )}
            {a.about}
          </>}
          <Button variant="primary" onClick={onClose}>{s.thanks ? "איזה כיף" : "סגירה"}</Button>
        </div>
      )}
    </Modal>
  );
}
