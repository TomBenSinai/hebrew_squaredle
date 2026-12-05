import { Pill, RotateIcon } from "../components";
import type { CSSProperties } from "react";

// the Israeli dreidel's four sides: נס גדול היה פה
const SIDES = ["נ", "ג", "ה", "פ"];

/**
 * Turns the board a quarter; the icon keeps turning the same way (App.css).
 * On Hanukkah it's a dreidel: each turn spins it and lands it on its next side.
 */
export function SpinButton({ turns, onClick, dreidel }: { turns: number; onClick: () => void; dreidel?: boolean }) {
  return (
    <Pill className={"round spinbtn" + (dreidel ? " dreidelbtn" : "")} aria-label="סיבוב הלוח" onClick={onClick}>
      {dreidel
        // a new key each turn starts the spin over; none on the first paint
        ? <Dreidel key={turns} face={turns % 4} spinning={turns > 0} />
        : <span className="spinicon" style={{ transform: `rotate(${turns * -90}deg)` }}><RotateIcon /></span>}
      <span className="tip" aria-hidden="true">{dreidel ? "סביבון" : "סיבוב"}</span>
    </Pill>
  );
}

/**
 * A small CSS 3D dreidel (App.css): four lettered sides, a handle and a point.
 * It rests showing `face`; when spinning it twirls, wobbles, falls on its side
 * showing that face, then stands back up.
 */
function Dreidel({ face, spinning }: { face: number; spinning: boolean }) {
  const i4 = [0, 1, 2, 3];
  return (
    <span className={"dreidel" + (spinning ? " spinning" : "")} aria-hidden="true"
      style={{ "--land": `${face * -90}deg` } as CSSProperties}>
      <span className="dr-cam">
        <i className="dr-shadow" />
        <span className="dr-tilt">
          <span className="dr-spin">
            <i className="dr-stem" /><i className="dr-stem" style={{ "--i": 1 } as CSSProperties} />
            <i className="dr-cap" />
            {SIDES.map((s, i) => <i key={s} className="dr-side" style={{ "--i": i } as CSSProperties}>{s}</i>)}
            {i4.map(i => <i key={i} className="dr-point" style={{ "--i": i } as CSSProperties} />)}
          </span>
        </span>
      </span>
    </span>
  );
}
