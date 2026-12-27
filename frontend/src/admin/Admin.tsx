import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { api, ApiError } from "../api/client";
import type { AdminCandidate, AdminDay, AdminDayRow, AdminMiss, AdminReport, AdminStats, AdminWord, WordChoice } from "../api/types";
import { Loader } from "../components";
import { shortDate, weekday } from "../lib/dates";
import { Swipe, type SwipeCard } from "./Swipe";
import "./Admin.css";

const RANGES = [14, 30, 90];

const num = (n: number) => n.toLocaleString("he-IL");
const pct = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "–");
const share = (s: number | null) => (s === null ? "–" : `${Math.round(100 * s)}%`);
/** "1 player" needs its own form in Hebrew */
const count = (n: number, one: string, many: string) => (n === 1 ? one : `${num(n)} ${many}`);

/** The owner's panel at /admin (backend/app/admin.py says who that is, and counts). */
export default function Admin() {
  const [mini, setMini] = useState(false);
  const [range, setRange] = useState(30);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<"denied" | "offline" | null>(null);
  const [tick, setTick] = useState(0);
  // the board whose words show; null: the newest
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => { document.title = "ניהול · ריבועון"; }, []);
  useEffect(() => {
    let stale = false;
    api.admin.stats(range, mini)
      .then(s => { if (!stale) { setStats(s); setError(null); } })
      .catch(e => { if (!stale) setError(e instanceof ApiError && e.status === 404 ? "denied" : "offline"); });
    return () => { stale = true; };
  }, [range, mini, tick]);

  if (error === "denied") {
    return (
      <div className="adm admmsg">
        <p>הדף הזה פתוח רק למנהל האתר. אם זה אתם, התחברו קודם במשחק וחזרו לכאן.</p>
        <a className="btn primary" href="/">למשחק</a>
      </div>
    );
  }
  if (!stats) {
    return (
      <div className="adm admmsg">
        {error ? <><p>לא הצלחנו לטעון את הנתונים.</p>
          <button type="button" className="btn" onClick={() => setTick(t => t + 1)}>ניסיון נוסף</button></>
          : <Loader size="lg" />}
      </div>
    );
  }

  const dayId = picked ?? stats.series.at(-1)?.id ?? null;
  return (
    <div className="adm">
      <div className="admpage">
        <header className="admtop">
          <h1 aria-label="ניהול">{[..."ניהול"].map((ch, i) => <i key={i} aria-hidden="true">{ch}</i>)}</h1>
          <Choice label="משחק" value={mini} options={[[false, "ריבועון"], [true, "ריבועוני"]]}
            onPick={m => { setMini(m); setPicked(null); }} />
          <span className="admtopend">
            <button type="button" className="pill" onClick={() => setTick(t => t + 1)}>רענון</button>
            <a className="pill" href="/">למשחק</a>
          </span>
        </header>
        {error && <p className="admerr" role="alert">הרענון נכשל. אלה הנתונים האחרונים שנטענו.</p>}

        <Today stats={stats} />
        <Trend stats={stats} range={range} onRange={setRange} picked={dayId} onPick={setPicked} />
        {dayId && <div className="admboard"><DayCard id={dayId} tick={tick} onPick={setPicked} /></div>}
        <Standouts stats={stats} />
        <Candidates stats={stats} onChosen={() => setTick(t => t + 1)} />
        <Section title="ניחושים שגויים" note="מילים שניסו ולא ברשימה, בכל הלוחות בטווח. מילה אמיתית שחוזרת כאן כנראה חסרה במילון.">
          <Misses rows={stats.misses} wide />
        </Section>
        <Reports stats={stats} onChange={() => setTick(t => t + 1)} />
        <People stats={stats} />
        <Places stats={stats} />
        <Boards stats={stats} onPick={setPicked} />

        <footer className="admfoot">
          שחקן נספר אחרי שמצא מילה אחת לפחות ביום של הלוח. אורח הוא דפדפן ולא אדם: מי ששיחק בשני מכשירים בלי
          להתחבר נספר פעמיים. הנתונים היומיים נספרים מ-{shortDate(stats.since)}.
        </footer>
      </div>
    </div>
  );
}

function Choice<T extends string | number | boolean>({ label, value, options, onPick }:
  { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="admchoice" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{text}</button>
      ))}
    </div>
  );
}

/** A ruled section: its title and note in the side column, the content beside them. */
function Section({ title, note, end, children }: { title: string; note?: ReactNode; end?: ReactNode; children: ReactNode }) {
  return (
    <section className="admsec">
      <div className="admside"><h2>{title}</h2>{note && <p className="admnote">{note}</p>}{end}</div>
      <div className="admmain">{children}</div>
    </section>
  );
}

function Stat({ value, label, sub }: { value: string; label: string; sub?: string }) {
  return (
    <div className="admstat">
      <dt>{label}</dt>
      <dd><b>{value}</b>{sub && <small>{sub}</small>}</dd>
    </div>
  );
}

/** The more players, the smaller the tiles, so the field keeps about the same size. */
const tileSize = (n: number) => (n <= 40 ? 46 : n <= 110 ? 32 : n <= 300 ? 20 : 12);

/** Today: the count, and every player as a tile, filled as far as they got on the board. */
function Today({ stats }: { stats: AdminStats }) {
  const now = stats.series.find(r => r.date === stats.today);
  if (!now) return <p className="admnote">אין לוח להיום.</p>;
  const before = stats.series.filter(r => r.date < stats.today).slice(-7);
  const yesterday = before.at(-1);
  const usual = before.length ? Math.round(before.reduce((s, r) => s + r.players, 0) / before.length) : null;
  return (
    <section className="admnow" aria-label="היום">
      <div className="admhero">
        <span className="admdate">{weekday(stats.today)} {shortDate(stats.today)}</span>
        <b>{num(now.players)}</b>
        <span className="admwhat">{now.players === 1 ? "שחקן היום" : "שחקנים היום"}</span>
        {yesterday && <small>אתמול, יום שלם: {num(yesterday.players)}<br />ממוצע ליום בשבוע האחרון: {num(usual!)}</small>}
      </div>
      <div className="admfield">
        {stats.crowd.length === 0 ? <p className="admempty">עוד אף אחד לא מצא מילה היום.</p> : (
          <div className="admcrowd" role="img" style={{ "--tile-w": `${tileSize(stats.crowd.length)}px` } as CSSProperties}
            aria-label={`${num(now.users)} מחוברים, ${num(now.guests)} אורחים, ${num(now.done)} סיימו`}>
            {stats.crowd.map((p, i) => (
              <i key={i} className={p.user ? "users" : "guests"}
                title={`${p.user ? "מחובר" : "אורח"}, ${p.share === 1 ? "סיים את הלוח" : share(p.share)}`}
                style={{ "--f": p.share, "--d": `${Math.round((500 * i) / stats.crowd.length)}ms` } as CSSProperties} />
            ))}
          </div>
        )}
        <p className="admlegend">
          <span><i className="users" />מחוברים <b>{num(now.users)}</b></span>
          {!stats.mini && <span><i className="guests" />אורחים <b>{num(now.guests)}</b></span>}
          <span className="admnote">כל ריבוע הוא שחקן, מלא לפי כמה מהלוח הוא מצא</span>
        </p>
      </div>
      <dl className="admstats">
        <Stat label="סיימו את הלוח" value={num(now.done)} sub={`${pct(now.done, now.players)} מהשחקנים`} />
        <Stat label="נמצא מהלוח בממוצע" value={share(now.avgShare)}
          sub={yesterday ? `אתמול ${share(yesterday.avgShare)}` : undefined} />
        <Stat label="משחקים בפעם הראשונה" value={num(now.newPlayers)} sub={`${pct(now.newPlayers, now.players)} מהשחקנים`} />
        <Stat label="מילים נמצאו" value={num(now.words)} sub="כולל בונוס" />
        <Stat label="חשבונות חדשים" value={num(stats.accounts.today)} sub={`${num(stats.accounts.week)} בשבוע האחרון`} />
      </dl>
    </section>
  );
}

/** Players per day, logged-in under guests. Time runs left to right; a tap picks the day below. */
function Trend({ stats, range, onRange, picked, onPick }:
  { stats: AdminStats; range: number; onRange: (n: number) => void; picked: string | null; onPick: (id: string) => void }) {
  const { series, mini } = stats;
  const [hover, setHover] = useState<string | null>(null);
  const shown = series.find(r => r.id === (hover ?? picked)) ?? series.at(-1);
  const top = Math.max(1, ...series.map(r => r.players));
  const every = Math.ceil(series.length / 7);
  return (
    <Section title="שחקנים ביום"
      end={<Choice label="טווח" value={range} options={RANGES.map(n => [n, `${n} ימים`])} onPick={onRange} />}>
      <div className="admlegend">
        {!mini && <><span><i className="users" />מחוברים</span><span><i className="guests" />אורחים</span></>}
        {shown && (
          <span className="admread" aria-live="polite">
            <b>{weekday(shown.date)} {shortDate(shown.date)}: {num(shown.players)}</b>
            {!mini && ` (${num(shown.users)} מחוברים, ${num(shown.guests)} אורחים)`}
          </span>
        )}
      </div>
      <div className="admchart" dir="ltr" onPointerLeave={() => setHover(null)}>
        <span className="admmax">{num(top)}</span>
        <div className="admbars">
          {series.map((r, i) => (
            <button key={r.id} type="button" aria-pressed={r.id === picked}
              aria-label={`${shortDate(r.date)}: ${count(r.players, "שחקן אחד", "שחקנים")}, ${num(r.users)} מחוברים`}
              onPointerEnter={() => setHover(r.id)} onFocus={() => setHover(r.id)} onBlur={() => setHover(null)}
              onClick={() => onPick(r.id)}>
              <span className="admcol">
                {r.guests > 0 && <i className="guests" style={{ height: `${(100 * r.guests) / top}%` }} />}
                {r.users > 0 && <i className="users" style={{ height: `${(100 * r.users) / top}%` }} />}
              </span>
              <span className="admtick">{(series.length - 1 - i) % every === 0 ? shortDate(r.date) : ""}</span>
            </button>
          ))}
        </div>
      </div>
    </Section>
  );
}

function DayCard({ id, tick, onPick }: { id: string; tick: number; onPick: (id: string) => void }) {
  const [day, setDay] = useState<AdminDay | null>(null);
  const [failed, setFailed] = useState(false);
  // today's words stay covered until asked for: the admin plays too
  const [peek, setPeek] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    setFailed(false);
    api.admin.day(id).then(d => { if (!stale) setDay(d); }, () => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [id, tick]);

  if (failed) return <Section title="הלוח"><p className="admerr" role="alert">לא הצלחנו לטעון את הלוח הזה.</p></Section>;
  if (!day) return <Section title="הלוח"><Loader /></Section>;
  const covered = day.today && !day.solved && peek !== day.id;
  const first = day.firstFinish;
  const most = Math.max(1, ...day.spread);
  const all = day.main.filter(w => w.found === day.players).length;
  const none = day.main.filter(w => !w.found).length;
  return (
    <Section title={`הלוח של ${weekday(day.date)} ${shortDate(day.date)}`}
      end={
        <span className="admnav">
          <button type="button" className="pill" disabled={!day.prev} onClick={() => day.prev && onPick(day.prev)}>הקודם</button>
          <button type="button" className="pill" disabled={!day.next} onClick={() => day.next && onPick(day.next)}>הבא</button>
        </span>
      }
      note={[day.theme, day.shape, `${count(day.players, "שחקן אחד", "שחקנים")} כולל ארכיון, ${num(day.users)} מחוברים`]
        .filter(Boolean).join(" · ")}>
      {day.players === 0 ? <p className="admnote">עוד לא שיחקו בלוח הזה.</p> : (
        <>
          <h3>עד איפה מגיעים</h3>
          <p className="admnote">
            כמה שחקנים מצאו כל חלק ממילות הלוח.{" "}
            {first && <>ראשון לסיים ביום עצמו: <bdi>{first.name ?? (first.user ? "שחקן מחובר בלי כינוי" : "אורח")}</bdi>, בשעה {first.at}.</>}
          </p>
          <ol className="admspread" dir="ltr">
            {day.spread.map((n, i) => (
              <li key={i}>
                <span className="admcol"><b>{n || ""}</b><i style={{ height: `${(84 * n) / most}%` }} /></span>
                <span className="admtick">{i === 10 ? "100%" : `${i * 10}%`}</span>
              </li>
            ))}
          </ol>

          {covered ? (
            <div className="admcover">
              <p>כאן מופיעות המילים של הלוח של היום, ועוד לא סיימתם אותו.</p>
              <button type="button" className="btn" onClick={() => setPeek(day.id)}>הצגת המילים</button>
            </div>
          ) : (
            <div className="admcols">
              <div>
                <h3>מילות הלוח</h3>
                <p className="admnote">
                  {num(day.main.length)} מילים, מהנפוצה לנדירה.{all > 0 && ` ${count(all, "מילה אחת", "מילים")} מצאו כולם.`}
                  {none > 0 && ` ${count(none, "מילה אחת", "מילים")} לא מצא אף אחד.`}
                </p>
                <Words key={day.id} rows={day.main} of={() => day.players} long />
              </div>
              <div>
                <h3>המילה הראשונה שמוצאים</h3>
                <Words rows={day.firstWords} of={() => day.players} />
                <h3>מילות בונוס</h3>
                <p className="admnote">נמצאו {num(day.bonus.length)} מתוך {num(day.bonusTotal)}.</p>
                <Words key={day.id} rows={day.bonus} of={() => day.players} long />
                <h3>ניחושים שגויים</h3>
                <Misses key={`${day.id} misses`} rows={day.misses} />
              </div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

const SHORT = 12;

/** A word in letter tiles, filled from its first letter as far as the share of players who found it. */
function WordBar({ w, fill }: { w: string; fill: number }) {
  const letters = [...w];
  const full = (i: number) => `${100 * Math.max(0, Math.min(1, fill * letters.length - i))}%`;
  return (
    <span className="admword">
      <span className="admsr">{w}</span>
      {letters.map((ch, i) => <i key={i} aria-hidden="true" style={{ "--f": full(i) } as CSSProperties}>{ch}</i>)}
    </span>
  );
}

function Words<W extends AdminWord>({ rows, of, long }: { rows: W[]; of: (r: W) => number; long?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return <p className="admnote">אין עדיין מספיק נתונים.</p>;
  const shown = long && !open ? rows.slice(0, SHORT) : rows;
  return (
    <>
      <ol className="admwords">
        {shown.map(r => (
          <li key={r.w}>
            <WordBar w={r.w} fill={r.found / (of(r) || 1)} />
            <b>{pct(r.found, of(r))}</b><small>{num(r.found)}/{num(of(r))}</small>
          </li>
        ))}
      </ol>
      {long && rows.length > SHORT && (
        <button type="button" className="admmore" onClick={() => setOpen(o => !o)}>
          {open ? "פחות" : `כל ${num(rows.length)} המילים`}
        </button>
      )}
    </>
  );
}

function Misses({ rows, wide }: { rows: AdminMiss[]; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return <p className="admnote">עוד לא נאספו ניחושים.</p>;
  const shown = wide || open ? rows : rows.slice(0, SHORT);
  return (
    <>
      <ol className={"admwords misses" + (wide ? " wide" : "")}>
        {shown.map(r => (
          <li key={r.w}>
            <WordBar w={r.w} fill={0} /><b>{num(r.tries)}</b>
            <small dir="rtl">{r.boards > 1 ? `ב-${num(r.boards)} לוחות` : ""}</small>
          </li>
        ))}
      </ol>
      {!wide && rows.length > SHORT && (
        <button type="button" className="admmore" onClick={() => setOpen(o => !o)}>{open ? "פחות" : "עוד ניחושים"}</button>
      )}
    </>
  );
}

const CHOICES: Record<WordChoice, string> = { main: "ללוח", bonus: "לבונוס", no: "לא" };

/** The three answers on a word the game lacks. */
function Verdict({ w, onChosen }: { w: string; onChosen: () => void }) {
  const [state, setState] = useState<"busy" | "failed" | null>(null);
  const choose = (c: WordChoice) => {
    setState("busy");
    api.admin.choose([w], c).then(() => { setState(null); onChosen(); }, () => setState("failed"));
  };
  return (
    <span className="admverdict" role="group" aria-label={`להוסיף את ${w}?`}>
      {(Object.keys(CHOICES) as WordChoice[]).map(c => (
        <button key={c} type="button" className="pill" disabled={state === "busy"} onClick={() => choose(c)}>{CHOICES[c]}</button>
      ))}
      {state === "failed" && <span className="admerr" role="alert">לא נשמר, נסו שוב</span>}
    </span>
  );
}

/** Words that passed the bar to be added: real, not in the game, and tried by many who could. */
function Candidates({ stats, onChosen }: { stats: AdminStats; onChosen: () => void }) {
  const { candidates, accepted } = stats;
  const [swiping, setSwiping] = useState(false);
  const [failed, setFailed] = useState(false);
  const send = (words: string[], c: WordChoice | null) => {
    setFailed(false);
    api.admin.choose(words, c).then(onChosen, () => setFailed(true));
  };
  const rare = candidates.filter(r => r.rare);
  const reported = new Map(stats.reports.missing.filter(r => !r.choice).map(r => [r.w, r]));
  const reports = (n: number) => count(n, "דיווח אחד", "דיווחים");
  // words in use first, then what only players reported, then the rare forms
  const cards: SwipeCard[] = [
    ...candidates.map(r => ({
      w: r.w, rank: r.rare ? 2 : 0, why: r.rare ? "במילון, אבל נדירה" : "בשימוש, לא במילון",
      tried: `${share(r.share)} ניסו (${num(r.tries)} מתוך ${num(r.seen)})` + (reported.has(r.w) ? ` · ${reports(reported.get(r.w)!.tries)}` : ""),
      notes: reported.get(r.w)?.notes ?? [],
    })),
    ...[...reported.values()].filter(r => !candidates.some(c => c.w === r.w))
      .map(r => ({ w: r.w, rank: 1, why: "שחקנים דיווחו שהיא חסרה", tried: reports(r.tries), notes: r.notes })),
  ].sort((a, b) => a.rank - b.rank);
  const all = () => {
    if (window.confirm(`להוסיף לבונוס את כל ${num(rare.length)} המילים מהמילון?`)) send(rare.map(r => r.w), "bonus");
  };
  return (
    <Section title="מועמדות להוספה"
      note="מילים אמיתיות שחסרות במשחק, ושלפחות 10 שחקנים ורבע ממי שהיו אצלם בלוח ניסו. האחוז הוא כמה מהם ניסו. בלי הלוח של היום.">
      {failed && <p className="admerr" role="alert">לא נשמר, נסו שוב.</p>}
      {cards.length > 0 && (
        <button type="button" className="btn primary admgo" onClick={() => setSwiping(true)}>
          מעבר על {count(cards.length, "מילה אחת", "מילים")} בהחלקה
        </button>
      )}
      <Swipe open={swiping} cards={cards} onClose={() => { setSwiping(false); onChosen(); }} />
      <div className="admcols">
        <div><h3>בשימוש, לא במילון</h3><p className="admnote">מילים נפוצות בעברית. אולי יש כאן גם שמות.</p>
          <CandidateList rows={candidates.filter(r => !r.rare)} onChosen={onChosen} /></div>
        <div><h3>במילון, אבל נדירות</h3><p className="admnote">צורות תקינות שכמעט לא כותבים, ובכל זאת מנסים.</p>
          <CandidateList rows={rare} onChosen={onChosen} />
          {rare.length > 1 && <button type="button" className="pill admall" onClick={all}>כולן לבונוס</button>}</div>
      </div>
      {accepted.length > 0 && (
        <>
          <h3>אושרו, ייכנסו בעדכון המילים הבא</h3>
          <ul className="admaccepted">
            {accepted.map(r => (
              <li key={r.w}><b>{r.w}</b> {CHOICES[r.choice]}
                <button type="button" aria-label={`ביטול האישור של ${r.w}`} onClick={() => send([r.w], null)}>ביטול</button></li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function CandidateList({ rows, onChosen }: { rows: AdminCandidate[]; onChosen: () => void }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return <p className="admnote">אין כרגע.</p>;
  return (
    <>
      <ol className="admwords cand">
        {(open ? rows : rows.slice(0, SHORT)).map(r => (
          <li key={r.w}>
            <WordBar w={r.w} fill={r.share} /><b>{share(r.share)}</b>
            <Verdict w={r.w} onChosen={onChosen} />
          </li>
        ))}
      </ol>
      {rows.length > SHORT && (
        <button type="button" className="admmore" onClick={() => setOpen(o => !o)}>
          {open ? "פחות" : `כל ${num(rows.length)} המילים`}
        </button>
      )}
    </>
  );
}

const ANSWERED = { main: "אושרה ללוח", bonus: "אושרה לבונוס", no: "נדחתה", in: "כבר במשחק ✓" };

function Reports({ stats, onChange }: { stats: AdminStats; onChange: () => void }) {
  const { missing, odd } = stats.reports;
  const [failed, setFailed] = useState<string | null>(null);
  const thank = (word: string, kind: "missing" | "odd") => {
    if (!window.confirm(`להגיד תודה על ${word}? המדווחים יראו כרטיס תודה במשחק ויקבלו פרס בטבלת המובילים.`)) return;
    setFailed(null);
    api.admin.thank(word, kind).then(onChange, () => setFailed(`${kind} ${word}`));
  };
  const list = (rows: AdminReport[], kind: "missing" | "odd", tag?: (r: AdminReport) => string) => rows.length ? (
    <ol className="admwords misses">
      {rows.map(r => (
        <li key={r.w}>
          <WordBar w={r.w} fill={0} /><b>{num(r.tries)}</b>
          <small dir="rtl">{[tag?.(r), r.boards > 1 && `ב-${num(r.boards)} לוחות`].filter(Boolean).join(" · ")}</small>
          {r.notes.length > 0 && <ul className="admwhy">{r.notes.map((n, i) => <li key={i}><bdi>{n}</bdi></li>)}</ul>}
          {kind === "missing" && <div className="admby">
            {r.choice ? <b>{ANSWERED[r.choice]}</b> : <Verdict w={r.w} onChosen={onChange} />}
          </div>}
          {r.by.length > 0 && (
            <div className="admby">
              <span>{r.by.map((p, i) => (
                <span key={i}>{i > 0 && ", "}<bdi>{p.name ?? p.email ?? "ללא שם"}</bdi>
                  {p.email && <> <a href={`mailto:${p.email}`} dir="ltr">{p.name ? p.email : "מייל"}</a></>}</span>
              ))}</span>
              {r.by.some(p => !p.thanked)
                ? <button type="button" className="pill" onClick={() => thank(r.w, kind)}>תודה</button>
                : <b>נאמרה תודה ✓</b>}
              {failed === `${kind} ${r.w}` && <span className="admerr" role="alert">לא נשלח, נסו שוב</span>}
            </div>
          )}
        </li>
      ))}
    </ol>
  ) : <p className="admnote">אין דיווחים.</p>;
  return (
    <Section title="דיווחי שחקנים" note="מילים ששחקנים דיווחו עליהן בטווח, גם בלוחות ישנים יותר, מספר הדיווחים על כל אחת ומה שכתבו עליה. מי שהסכים מופיע בשמו, ו&quot;תודה&quot; נותנת לו פרס.">
      <div className="admcols">
        <div><h3>מילים חסרות</h3><p className="admnote">ניסו, לא היו ברשימה, וביקשו להוסיף.</p>{list(missing, "missing")}</div>
        <div><h3>מילים מוזרות</h3><p className="admnote">נמצאות במשחק, ולדעתם לא צריכות. בלי הלוח של היום.</p>
          {list(odd, "odd", r => (r.main ? "לוח" : "בונוס"))}</div>
      </div>
    </Section>
  );
}

const DISTRICTS: Record<string, string> = {
  "Tel Aviv": "תל אביב", "Central District": "המרכז", "Haifa": "חיפה", "Jerusalem": "ירושלים",
  "Northern District": "הצפון", "Southern District": "הדרום", "Judea and Samaria Area": "יהודה ושומרון",
};
const countries = new Intl.DisplayNames("he", { type: "region" });

function Places({ stats }: { stats: AdminStats }) {
  const total = stats.places.reduce((s, p) => s + p.n, 0);
  const byCountry = new Map<string, number>();
  for (const { place, n } of stats.places) {
    const c = place.split("/")[0];
    byCountry.set(c, (byCountry.get(c) ?? 0) + n);
  }
  const israel = byCountry.get("IL") ?? 0;
  const districts = stats.places.filter(p => p.place.startsWith("IL"))
    .map(p => ({ name: DISTRICTS[p.place.slice(3)] ?? "לא ידוע", n: p.n }));
  const lands = [...byCountry].map(([c, n]) => ({ name: c ? countries.of(c) ?? c : "לא ידוע", n })).sort((a, b) => b.n - a.n);
  const list = (rows: { name: string; n: number }[], of: number) => (
    <ol className="admplaces">
      {rows.map(r => (
        <li key={r.name} style={{ "--f": `${(100 * r.n) / of}%` } as CSSProperties}>
          <span>{r.name}</span><i /><b>{pct(r.n, of)}</b><small>{num(r.n)}</small>
        </li>
      ))}
    </ol>
  );
  return (
    <Section title="מאיפה משחקים" note={<>
      כל שחקן נספר פעם ביום. המיקום הוא הערכה לפי כתובת האינטרנט, והמחוז בישראל לא תמיד מדויק. נתוני
      מיקום: <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer">IP Geolocation by DB-IP</a>.
    </>}>
      {total === 0 ? <p className="admnote">עוד לא נאספו נתונים.</p> : (
        <div className="admcols">
          <div><h3>מחוזות בישראל</h3>{israel ? list(districts, israel) : <p className="admnote">אין עדיין.</p>}</div>
          <div><h3>מדינות</h3>{list(lands, total)}</div>
        </div>
      )}
    </Section>
  );
}

function Standouts({ stats }: { stats: AdminStats }) {
  const { most, hardest, bonus } = stats.words;
  return (
    <Section title="מילים בולטות בטווח"
      note="לפי כל הלוחות בטווח שנבחר למעלה, בלי היום. רק מילים שהיו אצל 10 שחקנים לפחות.">
      <div className="admcols three">
        <div><h3>נמצאו הכי הרבה</h3><p className="admnote">לפי מספר השחקנים שמצאו.</p>
          <Words rows={most} of={r => r.seen} /></div>
        <div><h3>כמעט אף אחד לא מוצא</h3><p className="admnote">מילות לוח שאולי כדאי להעביר לבונוס.</p>
          <Words rows={hardest} of={r => r.seen} /></div>
        <div><h3>בונוס שהרבה מוצאים</h3><p className="admnote">מילות בונוס שאולי כדאי להעביר ללוח.</p>
          <Words rows={bonus} of={r => r.seen} /></div>
      </div>
    </Section>
  );
}

function People({ stats }: { stats: AdminStats }) {
  const { active, retention, accounts } = stats;
  const back = (r: { of: number; back: number }) => `${num(r.back)} מתוך ${num(r.of)} שחקנים חדשים`;
  return (
    <Section title="שחקנים וחשבונות">
      <dl className="admstats">
        <Stat label="חזרו למחרת" value={pct(retention.day.back, retention.day.of)} sub={back(retention.day)} />
        <Stat label="חזרו תוך שבוע" value={pct(retention.week.back, retention.week.of)} sub={back(retention.week)} />
        <Stat label="שחקנים ב-7 ימים" value={num(active.week.players)} sub={`${num(active.week.users)} מחוברים`} />
        <Stat label="שחקנים ב-30 יום" value={num(active.month.players)} sub={`${num(active.month.users)} מחוברים`} />
        <Stat label="חשבונות" value={num(accounts.total)} sub={`${num(accounts.active)} שיחקו בשבוע האחרון`} />
        <Stat label="בטבלת המובילים" value={num(accounts.listed)} sub={`${pct(accounts.listed, accounts.total)} מהחשבונות`} />
        <Stat label="התחברו עם Google" value={num(accounts.google)} sub={`${num(accounts.email)} עם קישור במייל`} />
      </dl>
    </Section>
  );
}

function Boards({ stats, onPick }: { stats: AdminStats; onPick: (id: string) => void }) {
  const about = (r: AdminDayRow) => [r.theme, r.shape].filter(Boolean).join(" · ");
  return (
    <Section title="כל הלוחות בטווח" note="לוח שמעט מסיימים ושנמצא ממנו מעט היה קשה. לחיצה על יום פותחת את המילים שלו.">
      <div className="admscroll">
        <table>
          <thead>
            <tr><th>יום</th><th>שחקנים</th><th>מחוברים</th>{!stats.mini && <th>אורחים</th>}<th>חדשים</th><th>מילים בלוח</th>
              <th>נמצא בממוצע</th><th>סיימו</th>{!stats.mini && <th>מהארכיון</th>}</tr>
          </thead>
          <tbody>
            {[...stats.series].reverse().map(r => (
              <tr key={r.id}>
                <th scope="row">
                  <button type="button" onClick={() => {
                    onPick(r.id);
                    document.querySelector(".admboard")?.scrollIntoView({ block: "start" });
                  }}>{weekday(r.date)} {shortDate(r.date)}</button>
                  {about(r) && <small>{about(r)}</small>}
                </th>
                <td>{num(r.players)}</td><td>{num(r.users)}</td>{!stats.mini && <td>{num(r.guests)}</td>}
                <td>{num(r.newPlayers)}</td><td>{num(r.mainTotal)}</td><td>{share(r.avgShare)}</td>
                <td>{num(r.done)} <small>{pct(r.done, r.players)}</small></td>
                {!stats.mini && <td>{r.later === null ? "–" : num(r.later)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
