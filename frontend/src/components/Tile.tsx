import type { CSSProperties, Ref } from "react";
import "./Tile.css";

export type TileState = "idle" | "on" | "show" | "show-bonus";

interface Props {
  letter: string;
  row: number;
  col: number;
  state?: TileState;
  /** no main word left uses this letter */
  dead?: boolean;
  /** main words left that start here (top corner); hidden when undefined or 0 */
  starts?: number;
  /** main words left that pass through here (bottom corner); hidden when undefined or 0 */
  uses?: number;
  /** in a word someone else in the room just found: which find, and which letter of it (Board.css lights them in turn) */
  their?: { n: number; at: number };
  ref?: Ref<HTMLDivElement>;
}

/** One letter on the board, placed on the board's CSS grid. */
export function Tile({ letter, row, col, state = "idle", dead, starts, uses, their, ref }: Props) {
  const cls = ["tile",
    state === "on" && "on",
    (state === "show" || state === "show-bonus") && "show",
    state === "show-bonus" && "bonus",
    their && "their",
    dead && "dead"].filter(Boolean).join(" ");
  return (
    <div ref={ref} className={cls} style={{ gridRow: row + 1, gridColumn: col + 1, "--w": row + col } as CSSProperties} aria-label={"האות " + letter}>
      {letter}
      {/* keyed by the count, so it pops again each time it drops */}
      {!!starts && <span key={`s${starts}`} className="hint starts" aria-hidden="true">{starts}</span>}
      {!!uses && <span key={`u${uses}`} className="hint uses" aria-hidden="true">{uses}</span>}
      {/* a layer of its own, keyed by the find: a letter that's in the next word too lights again */}
      {their && <span key={`t${their.n}`} className="theirlit" aria-hidden="true" style={{ "--k": their.at } as CSSProperties}>{letter}</span>}
    </div>
  );
}
