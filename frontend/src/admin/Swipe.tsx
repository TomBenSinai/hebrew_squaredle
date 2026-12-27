import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { api } from "../api/client";
import type { Definition, WordChoice } from "../api/types";
import { Loader, Modal } from "../components";
import "./Swipe.css";

export interface SwipeCard {
  w: string;
  /** what kind of word it is, and how many tried or reported it */
  why: string;
  tried: string;
  notes: string[];
}

/** how far a drag goes before letting go answers, in px */
const FAR = 90;
const LEAVE = 240;
const OUT: Record<WordChoice, [number, number]> = { bonus: [1, 0], no: [-1, 0], main: [0, -1] };
const STAMP: Record<WordChoice, string> = { bonus: "לבונוס", no: "לא", main: "ללוח" };
const KEYS: Record<string, WordChoice> = { ArrowRight: "bonus", ArrowLeft: "no", ArrowUp: "main" };

/** Where a drag of (x, y) is heading, if anywhere. */
const heading = (x: number, y: number, far: number): WordChoice | null =>
  -y > far && -y > Math.abs(x) ? "main" : x > far ? "bonus" : x < -far ? "no" : null;

/** The words that wait for an answer, one card at a time. Each answer is saved as it's given. */
export function Swipe({ open, cards, onClose }: { open: boolean; cards: SwipeCard[]; onClose: () => void }) {
  // the deck stays as it was when opened
  const [deck, setDeck] = useState<SwipeCard[]>([]);
  const [given, setGiven] = useState<WordChoice[]>([]);
  const [leaving, setLeaving] = useState<WordChoice | null>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const [unsaved, setUnsaved] = useState<Record<string, WordChoice | null>>({});
  const start = useRef<[number, number] | null>(null);
  const line = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!open) return;
    setDeck(cards);
    setGiven([]);
    setLeaving(null);
    setDrag(null);
    setUnsaved({});
  }, [open]);

  // one after the other, so taking an answer back can't overtake it
  const save = (w: string, c: WordChoice | null) => {
    line.current = line.current.then(() => api.admin.choose([w], c)).then(
      () => setUnsaved(({ [w]: _, ...rest }) => rest),
      () => setUnsaved(u => ({ ...u, [w]: c })));
  };

  const at = given.length;
  const card = deck[at];
  const answer = (c: WordChoice) => {
    if (!card || leaving) return;
    setLeaving(c);
    save(card.w, c);
    setTimeout(() => {
      setGiven(g => [...g, c]);
      setLeaving(null);
      setDrag(null);
    }, LEAVE);
  };
  const undo = () => {
    if (!at || leaving) return;
    save(deck[at - 1].w, null);
    setGiven(g => g.slice(0, -1));
  };
  const close = () => { line.current.then(onClose); };

  const keys = useRef((_: KeyboardEvent) => {});
  keys.current = e => {
    if (KEYS[e.key]) { e.preventDefault(); answer(KEYS[e.key]); }
    else if (e.key === "Backspace") { e.preventDefault(); undo(); }
  };
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => { if (!e.repeat) keys.current(e); };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [open]);

  const down = (e: PointerEvent<HTMLElement>) => {
    if (leaving || !e.isPrimary || (e.target as Element).closest("a")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = [e.clientX, e.clientY];
  };
  const move = (e: PointerEvent) => {
    if (start.current) setDrag([e.clientX - start.current[0], e.clientY - start.current[1]]);
  };
  const up = () => {
    if (!start.current) return;
    start.current = null;
    const c = drag && heading(...drag, FAR);
    if (c) answer(c);
    else setDrag(null);
  };
  const cancel = () => { start.current = null; setDrag(null); };

  const [x, y] = leaving ? [OUT[leaving][0] * 700, OUT[leaving][1] * 700 + (drag?.[1] ?? 0)] : drag ?? [0, 0];
  const stamp = leaving ?? heading(x, y, 24);
  const failed = Object.keys(unsaved);
  const count = (c: WordChoice) => given.filter(g => g === c).length;

  return (
    <Modal open={open} onClose={close} title="מילים להוספה" sheetClassName="swipesheet">
      <div className="swipe">
        <div className="swbar">
          <span>{Math.min(at + 1, deck.length)} מתוך {deck.length}</span>
          <button type="button" className="pill" disabled={!at || !!leaving} onClick={undo}>חזרה למילה הקודמת</button>
        </div>
        {card ? (
          <>
            <div className="swdeck">
              {deck.slice(at, at + 2).reverse().map(c => {
                const top = c === card;
                return (
                  <article key={c.w} className={"swcard" + (top ? " top" : "") + (top && leaving ? " leaving" : top && drag ? " held" : "")}
                    aria-hidden={!top}
                    style={top ? { transform: `translate(${x}px, ${y}px) rotate(${x / 22}deg)` } : undefined}
                    {...(top && { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: cancel })}>
                    {top && stamp && <span className={`swstamp ${stamp}`}>{STAMP[stamp]}</span>}
                    <Face card={c} />
                  </article>
                );
              })}
            </div>
            <div className="swbtns" dir="ltr">
              <button type="button" className="no" onClick={() => answer("no")}><i aria-hidden="true">✕</i>לא</button>
              <button type="button" className="main" onClick={() => answer("main")}><i aria-hidden="true">↑</i>ללוח</button>
              <button type="button" className="bonus" onClick={() => answer("bonus")}><i aria-hidden="true">✓</i>לבונוס</button>
            </div>
            <p className="swhint">החליקו ימינה לבונוס, שמאלה ללא, למעלה ללוח. גם חיצי המקלדת עובדים.</p>
          </>
        ) : (
          <div className="swdone">
            <h3>עברתם על הכול</h3>
            <p>{count("bonus")} לבונוס, {count("main")} ללוח, {count("no")} נדחו.<br />המילים שאושרו ייכנסו בעדכון המילים הבא.</p>
            <button type="button" className="btn primary" onClick={close}>סיום</button>
          </div>
        )}
        {failed.length > 0 && (
          <p className="admerr" role="alert">לא נשמר: {failed.join(", ")}{" "}
            <button type="button" className="pill" onClick={() => failed.forEach(w => save(w, unsaved[w]))}>ניסיון נוסף</button></p>
        )}
      </div>
    </Modal>
  );
}

function Face({ card }: { card: SwipeCard }) {
  const [def, setDef] = useState<Definition | null | "loading">("loading");
  useEffect(() => {
    const ctl = new AbortController();
    api.define(card.w, ctl.signal).then(setDef).catch(() => { if (!ctl.signal.aborted) setDef(null); });
    return () => ctl.abort();
  }, [card.w]);
  const letters = [...card.w];
  const entry = def && def !== "loading" ? def.entries[0] : undefined;
  const sense = entry?.senses.find(s => s.text);
  return (
    <>
      <h3 className="swword" aria-label={card.w} style={{ "--n": letters.length } as CSSProperties}>
        {letters.map((ch, i) => <i key={i} aria-hidden="true">{ch}</i>)}
      </h3>
      <p className="swtried"><b>{card.tried}</b><br />{card.why}</p>
      <div className="swdef">
        {def === "loading" ? <Loader label="מחפש הגדרה" /> : entry && sense
          ? <p><b>{entry.title}</b>{entry.info && ` · ${entry.info}`}<br />{sense.text}</p>
          : <p>לא נמצאה הגדרה במילוג.</p>}
        {card.notes.map((n, i) => <p key={i} className="swnote">שחקן כתב: <bdi>{n}</bdi></p>)}
      </div>
      <a href={"https://milog.co.il/" + encodeURIComponent(card.w)} target="_blank" rel="noopener noreferrer">למילוג</a>
    </>
  );
}
