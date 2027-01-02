import { useState, type ReactNode } from "react";
import { shortDate, weekday } from "../lib/dates";

/* What the panel's tabs share. */

export const num = (n: number) => n.toLocaleString("he-IL");
export const pct = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "–");
export const share = (s: number | null) => (s === null ? "–" : `${Math.round(100 * s)}%`);
/** "1 player" needs its own form in Hebrew */
export const count = (n: number, one: string, many: string) => (n === 1 ? one : `${num(n)} ${many}`);

export function Choice<T extends string | number | boolean>({ label, value, options, onPick }:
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
export function Section({ title, note, end, children }: { title: string; note?: ReactNode; end?: ReactNode; children: ReactNode }) {
  return (
    <section className="admsec">
      <div className="admside"><h2>{title}</h2>{note && <p className="admnote">{note}</p>}{end}</div>
      <div className="admmain">{children}</div>
    </section>
  );
}

export function Stat({ value, label, sub }: { value: string; label: string; sub?: string }) {
  return (
    <div className="admstat">
      <dt>{label}</dt>
      <dd><b>{value}</b>{sub && <small>{sub}</small>}</dd>
    </div>
  );
}

export interface Bar { id: string; date: string; users: number; guests: number }

/**
 * A column per day, logged-in under guests, and the numbers of the one pointed at. Time
 * runs left to right. With `onPick` a tap picks a day, and it stays marked.
 */
export function DayBars({ rows, guests = true, picked, onPick }:
  { rows: Bar[]; guests?: boolean; picked?: string | null; onPick?: (id: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const [tapped, setTapped] = useState<string | null>(null);
  const mark = onPick ? picked : tapped;
  const shown = rows.find(r => r.id === (hover ?? mark)) ?? rows.at(-1);
  const all = (r: Bar) => r.users + r.guests;
  const top = Math.max(1, ...rows.map(all));
  const every = Math.ceil(rows.length / 7);
  return (
    <>
      <div className="admlegend">
        {guests && <><span><i className="users" />מחוברים</span><span><i className="guests" />אורחים</span></>}
        {shown && (
          <span className="admread" aria-live="polite">
            <b>{weekday(shown.date)} {shortDate(shown.date)}: {num(all(shown))}</b>
            {guests && ` (${num(shown.users)} מחוברים, ${num(shown.guests)} אורחים)`}
          </span>
        )}
      </div>
      <div className="admchart" dir="ltr" onPointerLeave={() => setHover(null)}>
        <span className="admmax">{num(top)}</span>
        <div className="admbars">
          {rows.map((r, i) => (
            <button key={r.id} type="button" aria-pressed={r.id === mark}
              aria-label={`${shortDate(r.date)}: ${count(all(r), "שחקן אחד", "שחקנים")}, ${num(r.users)} מחוברים`}
              onPointerEnter={() => setHover(r.id)} onFocus={() => setHover(r.id)} onBlur={() => setHover(null)}
              onClick={() => (onPick ?? setTapped)(r.id)}>
              <span className="admcol">
                {r.guests > 0 && <i className="guests" style={{ height: `${(100 * r.guests) / top}%` }} />}
                {r.users > 0 && <i className="users" style={{ height: `${(100 * r.users) / top}%` }} />}
              </span>
              <span className="admtick">{(rows.length - 1 - i) % every === 0 ? shortDate(r.date) : ""}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
