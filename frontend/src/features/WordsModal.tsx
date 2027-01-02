import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Modal, Sheet, SheetBody } from "../components";
import type { FoundWord, PublicBoard, Reveal } from "../api/types";
import type { Finder } from "../state/useGame";
import { norm } from "../lib/hebrew";
import { groupOf, groupOfLength, groupTitle, leftText, type HintId } from "../lib/scoring";
import { Avatar } from "./Avatar";
import { GeltIcon } from "./Gelt";
import "./WordsModal.css";

interface ListProps {
  board: PublicBoard;
  found: FoundWord[];
  fresh: string | null;
  /** the main words still missing, part-spelled; null while the hint is shut */
  reveals: Reveal[] | null;
  /** the hints this player has opened on this board */
  hintsOpen: Set<HintId>;
  /** sort the groups by alphabet; held above so panel and modal stay in step */
  az: boolean;
  onToggleSort: () => void;
  onWord: (word: string) => void;
  /** the day's free word, on days that give one: the word given (null: not yet) */
  gift?: GiftOffer;
  /** on a shared board: who found a word (null: this player) */
  finder?: (by: number | undefined) => Finder | null;
}

export interface GiftOffer {
  word: string | null;
  /** take it: the slot picked, or any word */
  claim: (slot?: Reveal) => Promise<void>;
}

/** On a phone: a modal opened by tapping the word count. */
export function WordsModal({ open, onClose, sheetClassName, ...list }:
  ListProps & { open: boolean; onClose: () => void; sheetClassName?: string }) {
  return (
    <Modal open={open} onClose={onClose} title="מילים" sheetClassName={sheetClassName}>
      <SheetBody><WordsList {...list} /></SheetBody>
    </Modal>
  );
}

/** On a computer: always shown beside the board. */
export function WordsPanel({ className, ...list }: ListProps & { className?: string }) {
  return (
    <aside className={className} aria-label="המילים">
      <Sheet title={<>מילים <small className="wcount">{list.found.length}</small></>} className="wordspanel">
        <SheetBody><WordsList {...list} /></SheetBody>
      </Sheet>
    </aside>
  );
}

const SORT_KEY = "ribuon:words-az";
// on from the moment the hint opens, unless the player has turned it off
const readSort = () => { try { return localStorage.getItem(SORT_KEY) !== "0"; } catch { return true; } };
const writeSort = (on: boolean) => { try { localStorage.setItem(SORT_KEY, on ? "1" : "0"); } catch { /* private mode */ } };

/**
 * The a-b sort, remembered across visits. The panel and the modal are both
 * mounted at once, so this belongs to the screen that holds them: one state,
 * or turning it on in one would leave the other unsorted.
 */
export function useWordSort() {
  const [az, setAz] = useState(readSort);
  const toggleSort = useCallback(() => setAz(on => { writeSort(!on); return !on; }), []);
  return { az, toggleSort };
}

/** One line of a group: a word already found, or a slot for one still missing. */
type Entry = { word: string } | { slot: Reveal };
const sortKey = (e: Entry) => ("word" in e ? norm(e.word) : e.slot.pre);

/**
 * The a-b order of a group. A slot goes where its hidden word belongs, not just
 * by the letters it shows: that is the hint. Its `at` counts the words before it,
 * the slots among them included, so the rest are found words.
 */
function sortEntries(entries: Entry[]): Entry[] {
  const byKey = (a: Entry, b: Entry) => sortKey(a).localeCompare(sortKey(b), "he");
  const words = entries.filter(e => "word" in e).sort(byKey);
  const slots = entries.flatMap(e => ("slot" in e ? [e] : []));
  if (slots.some(e => e.slot.at === undefined)) return [...entries].sort(byKey);
  slots.sort((a, b) => a.slot.at! - b.slot.at!);
  const out: Entry[] = [];
  let w = 0;
  slots.forEach((e, i) => {
    while (w < words.length && w < e.slot.at! - i) out.push(words[w++]);
    out.push(e);
  });
  return out.concat(words.slice(w));
}

/**
 * Found words grouped by length, with how many are left in each group. Two
 * hints land here: sorting the groups by alphabet, and slots that part-spell
 * the main words still missing.
 */
function WordsList({ board, found, fresh, reveals, hintsOpen, az, onToggleSort, onWord, gift, finder }: ListProps) {
  // picking the gift: the slots turn into buttons
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setPicking(false); setFailed(false); }, [board.date]);
  const others = new Map(finder ? found.flatMap((f): [string, Finder][] => { const who = finder(f.by); return who ? [[f.w, who]] : []; }) : []);
  const main = found.filter(f => f.cat === "main").map(f => f.w);
  const bonus = found.filter(f => f.cat === "bonus").map(f => f.w);
  const canSort = hintsOpen.has("sort");
  const slotsOf = (length: number) =>
    hintsOpen.has("reveal") && reveals
      ? reveals.filter(r => groupOfLength(r.n) === length)
          .sort((a, b) => a.pre.localeCompare(b.pre, "he") || a.post.localeCompare(b.post, "he"))
          .map((slot): Entry => ({ slot }))
      : [];

  const groups: GroupProps[] = [];
  if (board.theme && board.themeTotal) {
    const got = found.filter(f => f.theme).map(f => f.w);
    groups.push({
      title: `מילות הנושא: ${board.theme}`, entries: got.map(word => ({ word })),
      left: board.themeTotal - got.length, kind: "theme",
    });
  }
  for (const { length, total } of board.groups) {
    const got = main.filter(w => groupOf(w) === length);
    groups.push({
      title: groupTitle(length),
      entries: [...got.map((word): Entry => ({ word })), ...slotsOf(length)],
      left: total - got.length,
    });
  }
  // (the tutorial's practice board has none; bonus words found still show)
  if (board.bonusTotal || bonus.length) groups.push({
    title: "בונוס", entries: bonus.map(word => ({ word })),
    left: Math.max(board.bonusTotal - bonus.length, 0), kind: "bonus",
  });

  if (canSort && az) {
    for (const g of groups) g.entries = sortEntries(g.entries);
  }

  const mainLeft = board.mainTotal - main.length;
  // slots to pick from: the reveal hint is open and they carry their place
  const canPick = hintsOpen.has("reveal") && !!reveals?.length && reveals.every(r => r.at !== undefined);
  const take = (slot?: Reveal) => {
    if (!gift || busy) return;
    setBusy(true);
    setFailed(false);
    gift.claim(slot)
      .then(() => setPicking(false))
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  const pickSlot = picking && gift && !gift.word ? take : undefined;
  return (
    <>
      {gift && !gift.word && mainLeft > 0 && (
        <GiftCard picking={picking} canPick={canPick} busy={busy} failed={failed}
          onTake={() => (canPick ? setPicking(p => !p) : take())} />
      )}
      {canSort && (
        <div className="wsort">
          <button type="button" className={"sortbtn" + (az ? " on" : "")} aria-pressed={az} onClick={onToggleSort}>
            מיון לפי א-ב
          </button>
        </div>
      )}
      {groups.map((g, i) => <WordGroup key={g.title} {...g} index={i} fresh={fresh} onWord={onWord}
        gifted={gift?.word ?? null} onPick={pickSlot} others={others} />)}
    </>
  );
}

/**
 * Hanukkah's דמי חנוכה: one word a day, free. Before the reveal hint there's
 * nothing to choose from, so it's a word at random; once the list shows the
 * missing words part-spelled, the player picks one of them.
 */
function GiftCard({ picking, canPick, busy, failed, onTake }:
  { picking: boolean; canPick: boolean; busy: boolean; failed: boolean; onTake: () => void }) {
  // the slots sit further down the list: bring the first into view
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (picking) ref.current?.parentElement?.querySelector(".slot.pick")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [picking]);
  return (
    <div ref={ref} className={"giftcard" + (picking ? " picking" : "")}>
      <GeltIcon className="giftcoin" />
      <div className="gifttext">
        <b>דמי חנוכה</b>
        <span>
          {failed ? "לא הצלחנו לתת את המילה, נסו שוב"
            : picking ? "הקישו על אחת המילים החסרות ברשימה, והיא שלכם"
            : canPick ? "מילה אחת במתנה היום: בחרו איזו"
            : "מילה אחת במתנה היום, מפתיעה"}
        </span>
      </div>
      <button type="button" className="giftbtn" disabled={busy} onClick={onTake}>
        {busy ? "רגע..." : picking ? "ביטול" : canPick ? "לבחירה" : "קבלו מילה"}
      </button>
    </div>
  );
}

interface GroupProps {
  title: string;
  entries: Entry[];
  left: number;
  kind?: "theme" | "bonus";
}

function WordGroup({ title, entries, left, kind, index, fresh, onWord, gifted, onPick, others }:
  GroupProps & {
    index: number; fresh: string | null; onWord: (w: string) => void;
    /** the day's free word: marked with a coin */
    gifted: string | null;
    /** set while the player picks the free word: slots become buttons */
    onPick?: (slot: Reveal) => void;
    /** word -> the other player in the room who found it */
    others: Map<string, Finder>;
  }) {
  return (
    <div className={"wgroup" + (kind ? " " + kind : "")} style={{ "--i": index } as CSSProperties}>
      <h3>{title}</h3>
      {entries.length > 0 && (
        <div className="wlist">
          {entries.map((e, i) => ("word" in e
            ? <button key={e.word} type="button" className={"w" + (e.word === fresh ? " fresh" : "")}
                title="הגדרה" onClick={() => onWord(e.word)}>
                {others.has(e.word) && <span className="wby" title={others.get(e.word)!.name}><Avatar {...others.get(e.word)!} size="xs" /></span>}
                {e.word}{e.word === gifted && <GeltIcon className="wcoin" label="דמי חנוכה" />}
              </button>
            : <Slot key={`slot${i}`} reveal={e.slot} onPick={onPick} />))}
        </div>
      )}
      <p className={"wleft" + (left === 0 ? " done" : "")}>{left === 0 ? "כל המילים נמצאו ✓" : leftText(left)}</p>
    </div>
  );
}

/** A word not found yet: its opening (and sometimes closing) letters, the rest blanked. */
function Slot({ reveal, onPick }: { reveal: Reveal; onPick?: (slot: Reveal) => void }) {
  const { n, pre, post } = reveal;
  const blanks = n - pre.length - post.length;
  // the dots are hidden from screen readers, so the whole hint rides on this
  // name; a plain span has no role to carry one, hence role="img"
  const label = `מילה בת ${n} אותיות שמתחילה ב־${pre}` + (post ? ` ומסתיימת ב־${post}` : "");
  const letters = <>
    <span className="on">{pre}</span>
    {Array.from({ length: blanks }, (_, i) => <span key={i} className="off" aria-hidden="true">·</span>)}
    {post && <span className="on">{post}</span>}
  </>;
  if (onPick) {
    return (
      <button type="button" className="w slot pick" aria-label={`לקבל במתנה: ${label}`} onClick={() => onPick(reveal)}>
        {letters}
      </button>
    );
  }
  return <span className="w slot" role="img" aria-label={label}>{letters}</span>;
}
