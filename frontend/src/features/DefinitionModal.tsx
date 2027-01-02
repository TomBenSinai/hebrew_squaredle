import { useEffect, useState } from "react";
import { Button, ExternalLinkIcon, LinkButton, Loader, Modal } from "../components";
import { api } from "../api/client";
import type { Definition } from "../api/types";
import { hasReported } from "../state/reports";
import "./DefinitionModal.css";

interface Props {
  word: string | null;
  onClose: () => void;
  onShow: (word: string) => void;
  /** the player wants to say the word doesn't belong in the game */
  onReport?: (word: string) => void;
  /** on a shared board: who found it */
  foundBy?: (word: string) => string | null;
}

const milogUrl = (w: string) => "https://milog.co.il/" + encodeURIComponent(w);

/** A found word's meaning from Milog (through the backend), and a link to the full entry. */
export function DefinitionModal({ word, onClose, onShow, onReport, foundBy }: Props) {
  // keep the last word while the card animates closed
  const [shown, setShown] = useState<string | null>(word);
  const [def, setDef] = useState<Definition | null | "loading">("loading");
  useEffect(() => {
    if (!word) return;
    setShown(word);
    setDef("loading");
    const ctl = new AbortController();
    api.define(word, ctl.signal).then(setDef).catch(() => { if (!ctl.signal.aborted) setDef(null); });
    return () => ctl.abort();
  }, [word]);

  const w = shown ?? "";
  const entry = def && def !== "loading" ? def.entries[0] : undefined;
  const sense = entry?.senses[0];
  const reported = hasReported("odd", w);
  const who = foundBy?.(w);

  return (
    <Modal open={!!word} onClose={onClose} title={w} sheetClassName="defcard" layer={30}>
      <div className="defbody">
        {who && <p className="defwho">מי מצא: <bdi>{who}</bdi></p>}
        {def === "loading" ? (
          <div className="defloading"><Loader label="מחפש הגדרה" /></div>
        ) : entry && sense ? (
          <>
            <p className="defmeta"><b>{entry.title}</b>{entry.info && ` · ${entry.info}`}</p>
            {sense.text && <p className="deftext">{sense.text}</p>}
            {sense.examples[0] && <p className="defex">{sense.examples[0]}</p>}
            {entry.senses.length > 1 && (
              <ol className="defmore" start={2}>
                {entry.senses.slice(1).filter(s => s.text).map(s => <li key={s.text}>{s.text}</li>)}
              </ol>
            )}
            <p className="defnote">מתוך מילוג</p>
          </>
        ) : (
          <p className="deftext">ההגדרה המלאה נמצאת במילוג.</p>
        )}
        <div className="defactions">
          <LinkButton variant="primary" external href={milogUrl(w)}>למילוג<ExternalLinkIcon /></LinkButton>
          <Button onClick={() => onShow(w)}>הצגה על הלוח</Button>
        </div>
        {onReport && (
          <p className="defreport">
            {reported ? "תודה על הדיווח, נבדוק את המילה." : <>
              מילה מוזרה שלא צריכה להיות במשחק?{" "}
              <button type="button" onClick={() => onReport(w)}>דווחו לנו</button>
            </>}
          </p>
        )}
      </div>
    </Modal>
  );
}
