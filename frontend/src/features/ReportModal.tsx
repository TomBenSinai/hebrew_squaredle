import { useRef, useState } from "react";
import { Button, Modal } from "../components";
import { NOTE_MAX, sendReport, type ReportTarget } from "../state/reports";
import { WordsEmblem } from "./Award";
import "./ReportModal.css";

const TEXT = {
  missing: { title: "מילה חסרה?", ask: "לא ברשימה, ולדעתכם צריכה להיות?", hint: "מה המילה אומרת? (לא חובה)" },
  odd: { title: "מילה מוזרה?", ask: "לא צריכה להיות במשחק?", hint: "למה היא מוזרה? (לא חובה)" },
};

/** Report a word, missing or odd, and say why if they like. */
export function ReportModal({ target, onClose, loggedIn }:
  { target: ReportTarget | null; onClose: () => void;
    /** undefined: login is off, so no one can be thanked */
    loggedIn?: boolean }) {
  // keep the last word while the card animates closed, and a fresh form each time it opens
  const last = useRef<{ target: ReportTarget; n: number } | null>(null);
  if (target && target !== last.current?.target) last.current = { target, n: (last.current?.n ?? 0) + 1 };
  const shown = last.current;
  return (
    <Modal open={!!target} onClose={onClose} title={shown ? TEXT[shown.target.kind].title : ""}
      sheetClassName="reportcard" layer={40}>
      {shown && <ReportForm key={shown.n} target={shown.target} onClose={onClose} loggedIn={loggedIn} />}
    </Modal>
  );
}

function ReportForm({ target, onClose, loggedIn }: { target: ReportTarget; onClose: () => void; loggedIn?: boolean }) {
  const [thank, setThank] = useState(true);
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "failed">("idle");
  const text = TEXT[target.kind];
  if (state === "sent") {
    return (
      <div className="reportbody">
        <p role="status">תודה! נבדוק את <b>{target.word}</b>.</p>
        <Button variant="primary" onClick={onClose}>סגירה</Button>
      </div>
    );
  }
  return (
    <form className="reportbody" onSubmit={e => {
      e.preventDefault();
      setState("busy");
      sendReport(target, note.trim(), !!loggedIn && thank).then(() => setState("sent"), () => setState("failed"));
    }}>
      <p><b>{target.word}</b> {text.ask}</p>
      <textarea rows={3} maxLength={NOTE_MAX} value={note} aria-label={text.hint} placeholder={text.hint}
        onChange={e => setNote(e.target.value)} />
      {loggedIn && (
        <label className="reportthank">
          <input type="checkbox" checked={thank} onChange={e => setThank(e.target.checked)} />
          <span>לשמור עם הדיווח את השם והמייל שלי, כדי שתוכלו להגיד לי תודה. הצעה שתעזור לנו מזכה בפרס <WordsEmblem className="reportaward" /> בטבלת המובילים, עם המילה שהצעתם.</span>
        </label>
      )}
      {loggedIn === false && (
        <p className="reportfine">שחקנים מחוברים שההצעה שלהם עוזרת לנו מקבלים פרס <WordsEmblem className="reportaward" /> בטבלת המובילים.</p>
      )}
      {state === "failed" && <p className="reporterr" role="alert">הדיווח לא נשלח. נסו שוב.</p>}
      <Button type="submit" variant="primary" disabled={state === "busy"}>שליחת דיווח</Button>
    </form>
  );
}
