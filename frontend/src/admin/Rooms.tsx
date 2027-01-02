import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { AdminRooms } from "../api/types";
import { Loader } from "../components";
import { shortDate } from "../lib/dates";
import { DayBars, num, pct, Section, Stat } from "./parts";

/** The shared boards: open now, and how they were played over the range. */
export function Rooms({ range, tick }: { range: number; tick: number }) {
  const [data, setData] = useState<AdminRooms | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stale = false;
    api.admin.rooms(range).then(d => { if (!stale) { setData(d); setFailed(false); } }, () => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [range, tick]);

  if (!data) return failed ? <p className="admerr" role="alert">לא הצלחנו לטעון את הלוחות המשותפים.</p> : <div className="admwait"><Loader /></div>;
  const { series, now, sizes } = data;
  const sum = (k: "opened" | "played" | "together" | "players" | "users" | "guests" | "boards" | "done" | "words") =>
    series.reduce((s, r) => s + r[k], 0);
  const [opened, played, together, players, boards, done] =
    [sum("opened"), sum("played"), sum("together"), sum("players"), sum("boards"), sum("done")];
  const today = series.at(-1)!;
  const per = (n: number) => (played ? (n / played).toLocaleString("he-IL", { maximumFractionDigits: 1 }) : "–");
  const most = Math.max(1, ...sizes);
  return (
    <>
      {failed && <p className="admerr" role="alert">הרענון נכשל. אלה הנתונים האחרונים שנטענו.</p>}
      <section className="admnow rooms" aria-label="לוחות משותפים">
        <div className="admhero">
          <span className="admdate">בטווח הזה</span>
          <b>{num(opened)}</b>
          <span className="admwhat">{opened === 1 ? "לוח משותף נפתח" : "לוחות משותפים נפתחו"}</span>
          <small>היום: {num(today.opened)}<br />
            {now.players ? <>משחקים ברגע זה: {num(now.players)}, {now.rooms === 1 ? "בלוח אחד" : `ב-${num(now.rooms)} לוחות`}</> : "אף אחד לא משחק ברגע זה"}</small>
        </div>
        <dl className="admstats">
          <Stat label="שיחקו בהם" value={num(played)} sub={`${pct(played, opened)} מאלה שנפתחו`} />
          <Stat label="שיחקו בהם ביחד" value={num(together)} sub="שניים לפחות מצאו מילה" />
          <Stat label="שחקנים" value={num(players)} sub={`${pct(sum("guests"), players)} אורחים`} />
          <Stat label="שחקנים ללוח משותף" value={per(players)} sub="בממוצע" />
          <Stat label="סבבים ללוח משותף" value={per(boards)} sub={`${num(boards)} בסך הכול`} />
          <Stat label="סבבים שנפתרו" value={num(done)} sub={`${pct(done, boards)} מהסבבים`} />
          <Stat label="מילים נמצאו" value={num(sum("words"))} sub="כולל בונוס" />
        </dl>
      </section>
      <Section title="שחקנים ביום" note="לפי היום שבו הלוח המשותף נפתח.">
        <DayBars rows={series.map(r => ({ ...r, id: r.date }))} />
      </Section>
      <Section title="כמה משחקים ביחד" note="כמה לוחות משותפים היו בכל גודל, לפי מי שמצא מילה.">
        {played === 0 ? <p className="admnote">עוד לא שיחקו בטווח הזה.</p> : (
          <ol className="admspread" dir="ltr">
            {sizes.map((n, i) => (
              <li key={i}>
                <span className="admcol"><b>{n || ""}</b><i style={{ height: `${(84 * n) / most}%` }} /></span>
                <span className="admtick">{i === 0 ? "לבד" : i === sizes.length - 1 ? `${i + 1}+` : i + 1}</span>
              </li>
            ))}
          </ol>
        )}
      </Section>
      <footer className="admfoot">
        שחקן נספר אחרי שמצא מילה, פעם אחת בכל לוח משותף ששיחק בו. סבב הוא לוח אחד שמצאו בו מילה: אחרי כל אחד אפשר
        לעבור ללוח חדש באותו קוד. אחרי שבוע בלי שחקנים הלוח המשותף נמחק, ונשארים ממנו רק המספרים שכאן. הנתונים
        נספרים מ-{shortDate(data.since)}.
      </footer>
    </>
  );
}
