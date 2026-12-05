import { candles, FRAME, VIEW } from "../lib/hanukkiah";
import "./Hanukkiah.css";

/**
 * A hanukkiah with its shamash and `lit` candles burning: how many (day N burns
 * the N rightmost), or which days' (1-8). `decorative` hides it from screen
 * readers, where the words beside it already say it; otherwise `label` names it.
 */
export function Hanukkiah({ lit, className, decorative, label }:
  { lit: number | number[]; className?: string; decorative?: boolean; label?: string }) {
  const n = typeof lit === "number" ? lit : lit.length;
  const name = label ?? (n === 1 ? "חנוכייה, נר אחד דולק" : `חנוכייה, ${n} נרות דולקים`);
  return (
    <svg className={["hanukkiah", className].filter(Boolean).join(" ")} viewBox={`0 0 ${VIEW.w} ${VIEW.h}`}
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": name })}>
      {!decorative && <title>{name}</title>}
      <g className="menorah">
        {FRAME.map(([d, w], i) => <path key={i} d={d} strokeWidth={w} />)}
      </g>
      {candles(lit).map((k, i) => (
        <g key={k.cx}>
          <rect className="candle" x={k.cx - 1.1} y={k.top - 5} width="2.2" height="5" rx=".5" />
          <path className="flame" d={k.flame} style={{ animationDelay: `${(i * .41) % 1.4}s` }} />
        </g>
      ))}
    </svg>
  );
}
