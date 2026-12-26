import { useEffect, useRef } from "react";
import { FlagIcon } from "../components";
import { hasReported } from "../state/reports";
import type { Toast } from "../state/useGame";
import "./Readout.css";

interface Props {
  /** the word being swiped, or the one waiting for an answer */
  current: string;
  /** the word is out with the server: show it as not yet final */
  waiting?: boolean;
  toast: Toast | null;
  onWord: (word: string) => void;
  /** the player wants to say the word in the message (toast.report) is missing */
  onReport?: () => void;
}

/** Above the board: the word being swiped, else the last message. */
export function Readout({ current, waiting, toast, onWord, onReport }: Props) {
  // a tap on a letter hides the toast for a moment; when it comes back the "+1" stays put
  const spent = useRef<Toast | null>(null);
  useEffect(() => { if (current && toast) spent.current = toast; }, [current, toast]);
  return (
    <div className="readout">
      <div className={waiting ? "current waiting" : "current"} aria-live="polite" aria-busy={waiting || undefined}>
        {waiting
          ? [...current].map((letter, i) => (
              // the dip travels along the word, from its first letter on the right
              <span key={i} className="wl" style={{ animationDelay: `${450 + i * 70}ms` }}>{letter}</span>
            ))
          : current}
      </div>
      {!current && toast && (
        <div className={`toast ${toast.kind}`} role="status">
          <span className="toastline">
            {toast.word ? <ToastWord toast={toast} word={toast.word} onWord={onWord} /> : toast.text}
            {/* a new main word: "+1" pops up beside it, so the find reads as a point scored */}
            {toast.kind === "main" && spent.current !== toast && <span key={toast.word} className="gain" aria-hidden="true"><bdi>+1</bdi></span>}
            {toast.report && onReport && !hasReported("missing", toast.report.word) && (
              <button type="button" className="reportbtn" aria-label={`דיווח: ${toast.report.word} חסרה במשחק`}
                title="מילה חסרה? דווחו לנו" onClick={onReport}><FlagIcon /></button>
            )}
          </span>
          {toast.note && <span className={`note hint-${toast.note.hint}`}>{toast.note.text}</span>}
        </div>
      )}
    </div>
  );
}

/** A found word inside the message: tap it for its definition. */
function ToastWord({ toast, word, onWord }: { toast: Toast; word: string; onWord: (w: string) => void }) {
  const [before, ...rest] = toast.text.split(word);
  return (
    <button type="button" className="toastbtn" onClick={() => onWord(word)}>
      {before}<span className="tw">{word}</span>{rest.join(word)}
    </button>
  );
}
