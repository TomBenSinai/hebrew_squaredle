import { useState, type CSSProperties, type FormEvent } from "react";
import { api, ApiError } from "../api/client";
import type { AuthInfo, User } from "../api/types";
import { Button, GoogleLogo, LinkButton, Modal, SheetBody } from "../components";
import { deleteAccount, logOut, NotSyncedError, type AuthNotice } from "../state/auth";
import { Avatar } from "./Avatar";
import "./AccountModal.css";

interface Props {
  open: boolean;
  onClose: () => void;
  auth: AuthInfo;
  notice: AuthNotice | null;
  /** days this device has progress on */
  savedDays: number;
  /** the player changed how the leaderboard shows them (name, photo) */
  onUser: (patch: Partial<User>) => void;
}

const NOTICES: Record<AuthNotice, { text: string; bad?: boolean }> = {
  "welcome": { text: "החשבון מוכן. מה ששיחקתם במכשיר הזה נשמר בו." },
  "welcome-back": { text: "התחברתם. ההתקדמות מהחשבון שלכם כאן." },
  "link-expired": { text: "הקישור כבר לא בתוקף: הוא עובד פעם אחת ורק 15 דקות. בקשו קישור חדש.", bad: true },
  "google-failed": { text: "ההתחברות עם Google לא הצליחה. נסו שוב.", bad: true },
  "offline": { text: "אין חיבור לשרת. נסו שוב בעוד רגע.", bad: true },
};

/** Log in to keep progress on every device, or, logged in, the account itself. */
export function AccountModal({ open, onClose, auth, notice, savedDays, onUser }: Props) {
  const note = notice && NOTICES[notice];
  // just logged in without a leaderboard name: asked for it first, once (saving it,
  // skipping or later clearing it goes to the account card)
  const [askName, setAskName] = useState(() => (notice === "welcome" || notice === "welcome-back")
    && !!auth.user && !auth.user.nickname);
  return (
    <Modal open={open} onClose={onClose} title={auth.user ? "החשבון" : "התחברות"} sheetClassName="acctcard">
      <SheetBody className="acctbody">
        {note && <p className={"acctnote" + (note.bad ? " bad" : "")} role="status">{note.text}</p>}
        {askName && auth.user
          ? <NamePrompt user={auth.user}
              onUser={patch => { if (patch.nickname) setAskName(false); onUser(patch); }} onSkip={() => setAskName(false)} />
          : auth.user
          ? <SignedIn user={auth.user} savedDays={savedDays} onUser={onUser} />
          : <SignIn providers={auth.providers} />}
      </SheetBody>
    </Modal>
  );
}

// --- logged out ----------------------------------------------------------------

const EMAIL_ERRORS: Record<string, string> = {
  bad_email: "זו לא נראית כמו כתובת מייל.",
  too_many: "ביקשתם כמה קישורים ברצף. נסו שוב בעוד כמה דקות.",
  send_failed: "לא הצלחנו לשלוח את המייל. נסו שוב מאוחר יותר.",
};

function SignIn({ providers }: { providers: AuthInfo["providers"] }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const to = email.trim();
    if (!to || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.auth.emailStart(to);
      setSentTo(to);
    } catch (err) {
      setError(err instanceof ApiError
        ? EMAIL_ERRORS[err.detail ?? ""] ?? EMAIL_ERRORS.send_failed
        : "אין חיבור. בדקו את האינטרנט ונסו שוב.");
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <div className="acctsent" style={{ "--i": 0 } as CSSProperties}>
        <Envelope />
        <h3 className="accthead">בדקו את המייל</h3>
        <p>שלחנו קישור כניסה אל <b dir="ltr">{sentTo}</b>.<br />הוא תקף ל־15 דקות. אפשר לפתוח אותו גם ממכשיר אחר.</p>
        {error && <p className="accterr" role="alert">{error}</p>}
        <p className="acctfine">
          לא הגיע? בדקו בתיקיית הספאם, או{" "}
          <button type="button" className="linkish" onClick={() => send()} disabled={busy}>שלחו שוב</button>
          {" · "}
          <button type="button" className="linkish" onClick={() => { setSentTo(null); setError(null); }}>
            כתובת אחרת
          </button>
        </p>
      </div>
    );
  }

  return (
    <>
      <SyncPicture />
      <p className="acctlead" style={{ "--i": 1 } as CSSProperties}>
        התחברו לחשבון ותוכלו לשמור את ההתקדמות שלכם במשחק ולהמשיך אותה בכל מכשיר. בפתיחת חשבון
        חדש, מה ששיחקתם עד עכשיו במכשיר הזה יישמר בו.
      </p>

      <div className="acctways" style={{ "--i": 2 } as CSSProperties}>
        {providers.google && (
          <a className="btn gbtn" href={api.auth.googleStart}>
            <GoogleLogo />
            <span>המשך עם Google</span>
          </a>
        )}
        {providers.google && providers.email && <div className="acctor"><span>או עם קישור במייל</span></div>}
        {providers.email && (
          <form className="acctform" onSubmit={send} noValidate>
            <input aria-label="כתובת מייל" className="acctinput" type="email" inputMode="email" autoComplete="email"
              dir="ltr" placeholder="name@example.com" value={email} required
              aria-invalid={!!error || undefined} aria-describedby={error ? "acct-email-err" : undefined}
              onChange={e => setEmail(e.target.value)} />
            <Button type="submit" variant="primary" disabled={busy || !email.trim()}>
              {busy ? "שולחים…" : "שלחו לי קישור"}
            </Button>
          </form>
        )}
        {error && <p id="acct-email-err" className="accterr" role="alert">{error}</p>}
      </div>

      <p className="acctfine" style={{ "--i": 3 } as CSSProperties}>
        המידע היחיד שאנחנו שומרים הוא המייל (והשם שלכם אם אתם מתחברים דרך ג'ימייל). אפשר למחוק את
        החשבון אם תרצו. <a href="/privacy.html" target="_blank" rel="noopener">מדיניות הפרטיות</a>.
      </p>
    </>
  );
}

/**
 * The idea in one picture: a word swiped on the phone draws itself, travels
 * along the arc, and lights up on the laptop too. Same board, same path as the
 * rules' demo, so it reads as the game's own drawing.
 */
function SyncPicture() {
  // 3x3, cell 0 at the top right (Hebrew reads from the right); the path spells שמור
  const letters = ["ש", "מ", "א", "ב", "ו", "ר", "ת", "ה", "נ"];
  const path = [0, 1, 4, 5];
  const cell = 20, gap = 4;
  const board = (x: number, y: number, cls: string) => {
    const at = (i: number) => ({ cx: x + (2 - (i % 3)) * (cell + gap), cy: y + Math.floor(i / 3) * (cell + gap) });
    return (
      <g className={cls}>
        <polyline pathLength={100}
          points={path.map(i => { const { cx, cy } = at(i); return `${cx + cell / 2},${cy + cell / 2}`; }).join(" ")} />
        {letters.map((l, i) => {
          const { cx, cy } = at(i);
          return (
            <g key={i} className={path.includes(i) ? "on" : undefined}
              style={{ "--k": path.indexOf(i) } as CSSProperties}>
              <rect x={cx} y={cy} width={cell} height={cell} rx={4} />
              <text x={cx + cell / 2} y={cy + cell / 2 + 4.5} textAnchor="middle">{l}</text>
            </g>
          );
        })}
      </g>
    );
  };
  return (
    <svg className="acctpic" viewBox="0 0 300 150" role="img" aria-label="אותו לוח, בטלפון ובמחשב">
      {/* laptop, left */}
      <rect className="frame" x="22" y="22" width="132" height="88" rx="7" />
      <path className="frame" d="M8 118h160l-8 10H16z" />
      {board(54, 30, "mini late")}
      {/* phone, right */}
      <rect className="frame" x="208" y="8" width="78" height="134" rx="14" />
      <path className="frame notch" d="M236 16h22" />
      {board(211, 40, "mini")}
      {/* what travels between them */}
      <path className="arc" d="M204 46C186 8 128 0 112 16" pathLength={100} />
      <circle className="spark" r="3.2" />
    </svg>
  );
}

function Envelope() {
  return (
    <svg className="acctenv" viewBox="0 0 64 48" aria-hidden="true">
      <rect x="3" y="5" width="58" height="40" rx="5" />
      <path d="M5 8l27 21L59 8" />
    </svg>
  );
}

// --- logged in -----------------------------------------------------------------

function SignedIn({ user, savedDays, onUser }:
  { user: User; savedDays: number; onUser: (patch: Partial<User>) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const shown = user.name || user.email || "";

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();                         // reloads the page on success
    } catch (err) {
      setError(err instanceof NotSyncedError
        ? "חלק מההתקדמות עוד לא הגיע לשרת. בדקו את החיבור ונסו שוב, כדי שלא יאבד."
        : "אין חיבור לשרת. נסו שוב בעוד רגע.");
      setBusy(false);
    }
  };

  return (
    <>
      <div className="acctid" style={{ "--i": 0 } as CSSProperties}>
        <Avatar name={shown} picture={user.picture} size="lg" />
        <div className="acctwho">
          <b>{shown}</b>
          {user.name && user.email && <span dir="ltr">{user.email}</span>}
        </div>
      </div>

      <div className="acctsaved" style={{ "--i": 1 } as CSSProperties}>
        <span className="acctcount">{savedDays}</span>
        <span>{savedDays === 1 ? "יום שמור בחשבון" : "ימים שמורים בחשבון"}, ומחכים לכם בכל מכשיר שתתחברו ממנו.</span>
      </div>

      <Nickname user={user} onUser={onUser} />

      {error && <p className="accterr" role="alert">{error}</p>}

      <div className="acctactions" style={{ "--i": 3 } as CSSProperties}>
        {user.admin && <LinkButton className="acctadmin" href="/admin">לוח הניהול</LinkButton>}
        <Button onClick={() => run(logOut)} disabled={busy}>התנתקות</Button>
        <p className="acctfine">ההתקדמות נשארת בחשבון, והמכשיר הזה יתחיל מחדש.</p>
      </div>

      <div className="acctdanger" style={{ "--i": 4 } as CSSProperties}>
        {confirming ? (
          <div className="acctconfirm" role="group" aria-label="מחיקת החשבון">
            <p>למחוק את החשבון ואת כל ההתקדמות השמורה בו? אי אפשר לבטל את זה.</p>
            <div className="acctrow">
              <Button className="danger" onClick={() => run(deleteAccount)} disabled={busy}>מחיקה לצמיתות</Button>
              <Button onClick={() => setConfirming(false)} disabled={busy}>ביטול</Button>
            </div>
          </div>
        ) : (
          <button type="button" className="linkish muted" onClick={() => setConfirming(true)}>מחיקת החשבון</button>
        )}
      </div>
    </>
  );
}

/**
 * Just logged in without a leaderboard name yet: before anything else, how to
 * appear on it, their real name (Google's, when there is one) or a nickname,
 * and their photo or not. Saving or skipping goes on to the account card.
 */
function NamePrompt({ user, onUser, onSkip }:
  { user: User; onUser: (patch: Partial<User>) => void; onSkip: () => void }) {
  return (
    <div className="acctwelcome">
      <h3 className="accthead" style={{ "--i": 0 } as CSSProperties}>איך תופיעו בטבלת המובילים?</h3>
      <p className="acctfine" style={{ "--i": 1 } as CSSProperties}>
        עם השם שלכם חברים יזהו אתכם. הוא גלוי לכל השחקנים, ואפשר לשנות אותו מתי שרוצים בכרטיס החשבון.
      </p>
      <Nickname user={user} onUser={onUser} bare />
      <button type="button" className="linkish muted acctskip" style={{ "--i": 3 } as CSSProperties}
        onClick={onSkip}>אולי אחר כך</button>
    </div>
  );
}

const NICK_ERRORS: Record<string, string> = {
  bad_nickname: "שם הוא 2 עד 30 אותיות או ספרות (אפשר גם רווח, נקודה, מקף או גרש), בלי ניקוד ואמוג'י.",
  bad_real_name: "צריך שם פרטי ושם משפחה.",
  nickname_taken: "הכינוי הזה כבר תפוס. נסו אחר.",
};

/** A name split into the two fields: the first word, and the rest as the last name. */
function splitName(name: string): [string, string] {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  return [first, rest.join(" ")];
}

/**
 * The name the leaderboard shows; without one the player stays off it. Either
 * their real name, first and last (filled in from Google), which others may
 * share, or a nickname, which no one else may have. And whether their photo
 * shows beside it.
 */
function Nickname({ user, onUser, bare }:
  { user: User; onUser: (patch: Partial<User>) => void;
    /** in the name prompt: no label or note, its own heading says it */
    bare?: boolean }) {
  const current = user.nickname, currentReal = !!current && user.nicknameReal;
  const suggestion = () => splitName(cleanSuggestion(user.name));
  const [mode, setMode] = useState<"real" | "nick">(current && !currentReal ? "nick" : "real");
  const [[first, last], setName] = useState(() => currentReal ? splitName(current) : suggestion());
  const [nick, setNick] = useState(current && !currentReal ? current : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async (nickname: string | null, real: boolean) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const r = await api.auth.setNickname(nickname, real);
      if (!r.nickname) {                        // off the list: offer the name again
        setMode("real");
        setName(suggestion());
        setNick("");
      }
      setSaved(true);
      onUser({ nickname: r.nickname, nicknameReal: r.real });
    } catch (err) {
      setError(err instanceof ApiError && err.detail && NICK_ERRORS[err.detail]
        ? NICK_ERRORS[err.detail] : "אין חיבור לשרת. נסו שוב בעוד רגע.");
    } finally {
      setBusy(false);
    }
  };
  const real = mode === "real";
  const value = (real ? `${first.trim()} ${last.trim()}` : nick).trim().split(/\s+/).join(" ");
  const ready = real ? !!first.trim() && !!last.trim() : !!value;
  const changed = value !== (current ?? "") || real !== currentReal;
  const submit = (e: FormEvent) => { e.preventDefault(); if (ready && changed) save(value, real); };
  const touched = () => { setSaved(false); setError(null); };
  const field = {
    className: "acctinput name", dir: "auto",
    "aria-invalid": !!error || undefined, "aria-describedby": error ? "acct-nick-err" : undefined,
  } as const;

  return (
    <div className="acctnick" style={{ "--i": 2 } as CSSProperties}>
      {!bare && <span className="acctlabel" id="acct-nick">השם בטבלת המובילים</span>}
      <form className="acctform" onSubmit={submit} noValidate aria-labelledby={bare ? undefined : "acct-nick"}>
        {real ? <>
          <input {...field} aria-label="שם פרטי" placeholder="שם פרטי" autoComplete="given-name" maxLength={20}
            value={first} onChange={e => { setName([e.target.value, last]); touched(); }} />
          <input {...field} aria-label="שם משפחה" placeholder="שם משפחה" autoComplete="family-name" maxLength={20}
            value={last} onChange={e => { setName([first, e.target.value]); touched(); }} />
        </> : (
          <input {...field} aria-label="כינוי" placeholder="כינוי, למשל: מלכת המילים" autoComplete="nickname" maxLength={30}
            value={nick} onChange={e => { setNick(e.target.value); touched(); }} />
        )}
        <Button type="submit" disabled={busy || !ready || !changed}>{busy ? "שומרים…" : "שמירה"}</Button>
      </form>
      {error && <p id="acct-nick-err" className="accterr" role="alert">{error}</p>}
      <p className="acctfine acctkind">
        {real ? "כמה שחקנים יכולים להופיע באותו שם. " : "כינוי הוא רק שלכם: אף אחד אחר לא יוכל לבחור אותו. "}
        <button type="button" className="linkish muted" onClick={() => { setMode(real ? "nick" : "real"); touched(); }}>
          {real ? "או כינוי במקום" : "בעצם, עם השם שלי"}
        </button>
      </p>
      <PhotoChoice user={user} onUser={onUser} />
      {!bare && <p className="acctfine" role="status">
        {saved && current ? "נשמר. כך תופיעו בטבלה." : saved ? "הוסרתם מהטבלה." : current
          ? <>השם גלוי לכל השחקנים.{" "}
              <button type="button" className="linkish muted" onClick={() => save(null, false)} disabled={busy}>הסרה מהטבלה</button></>
          : "בלי שם לא תופיעו בטבלה. השם גלוי לכל השחקנים."}
      </p>}
    </div>
  );
}

/** Their Google photo beside their name on the leaderboard, or not (none for an email login). */
function PhotoChoice({ user, onUser }: { user: User; onUser: (patch: Partial<User>) => void }) {
  const [error, setError] = useState(false);
  if (!user.picture) return null;
  const toggle = async (show: boolean) => {
    setError(false);
    onUser({ showPicture: show });              // at once; put back if the server says no
    try {
      await api.auth.setShowPicture(show);
    } catch {
      onUser({ showPicture: !show });
      setError(true);
    }
  };
  return (
    <>
      <label className="acctphoto">
        <input type="checkbox" checked={user.showPicture} onChange={e => toggle(e.target.checked)} />
        <Avatar name={user.name} picture={user.picture} />
        <span>להציג את התמונה שלי מ־Google בטבלה</span>
      </label>
      {error && <p className="accterr" role="alert">אין חיבור לשרת. נסו שוב בעוד רגע.</p>}
    </>
  );
}

/** The account's name, if it's one the leaderboard would take (an email address isn't). */
function cleanSuggestion(name: string): string {
  if (name.includes("@")) return "";
  return name.normalize("NFC").replace(/[^\p{L}\p{N}' .-]/gu, "").replace(/\s+/g, " ").trim();
}
