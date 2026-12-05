import { Pill, RotateIcon } from "../components";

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
        ? <span key={turns} className={"dreidel" + (turns ? " spinning" : "")}><DreidelIcon side={SIDES[turns % 4]} /></span>
        : <span className="spinicon" style={{ transform: `rotate(${turns * -90}deg)` }}><RotateIcon /></span>}
      <span className="tip" aria-hidden="true">{dreidel ? "סביבון" : "סיבוב"}</span>
    </Pill>
  );
}

function DreidelIcon({ side }: { side: string }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path d="M12 1.6V5.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M6.6 6.6Q6.6 5.4 7.8 5.4H16.2Q17.4 5.4 17.4 6.6V14.2L12 22.4 6.6 14.2Z"
        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <text x="12" y="13.9" textAnchor="middle" fontSize="9" fontWeight="800" fill="var(--amber-fill)"
        fontFamily="Rubik, Arial Hebrew, Arial, sans-serif">{side}</text>
    </svg>
  );
}
