import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from "react";
import { Tile, type TileState } from "../components";
import { findPath, type Layout } from "../lib/layout";
import { Avatar } from "./Avatar";
import type { Hints } from "../state/useGame";
import { LETTER_MS, STAY_MS, type TheirFind } from "../hooks/useTheirFinds";
import type { SpinPhase } from "../hooks/useSpin";
import "./Board.css";

interface Props {
  layout: Layout;
  path: number[];
  live: Set<number> | null;
  hints: Hints | null;
  flash: { cells: number[]; bonus: boolean } | null;
  spin: SpinPhase;
  /** the board was just solved: a wave runs across the tiles */
  won?: boolean;
  /** a shared board: the word someone else just found, traced in their colour */
  theirs?: TheirFind | null;
  tileRefs: RefObject<(HTMLDivElement | null)[]>;
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLElement>) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
  };
}

/** The letter grid (any shape) with the swipe trace drawn over it. */
export function Board({ layout, path, live, hints, flash, spin, won, theirs, tileRefs, handlers }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [trace, setTrace] = useState({ box: "0 0 0 0", points: "", width: 0 });

  // the trace joins tile centres, so it's measured after layout (and on resize)
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const measure = () => {
      const rect = board.getBoundingClientRect();
      const points = path.map(i => {
        const r = tileRefs.current[i]?.getBoundingClientRect();
        return r ? `${r.left - rect.left + r.width / 2},${r.top - rect.top + r.height / 2}` : "";
      }).join(" ");
      setTrace({ box: `0 0 ${rect.width} ${rect.height}`, points, width: rect.width / 16 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(board);
    return () => ro.disconnect();
  }, [path, layout, tileRefs]);

  const word = theirs?.w;
  const theirPath = useMemo(() => (word && findPath(layout, word)) || null, [layout, word]);
  const flashSet = new Set(flash?.cells);
  const stateOf = (i: number): TileState =>
    path.includes(i) ? "on" : flashSet.has(i) ? (flash!.bonus ? "show-bonus" : "show") : "idle";

  return (
    <div className="board" ref={boardRef} {...handlers}
      style={theirs ? { "--their": `oklch(.58 .15 ${theirs.hue})`, "--letter": `${LETTER_MS}ms`, "--stay": `${STAY_MS}ms` } as CSSProperties : undefined}>
      <svg className="trace" viewBox={trace.box} aria-hidden="true">
        <polyline points={trace.points} strokeWidth={trace.width} />
      </svg>
      <div className={"tiles" + (spin === "spin" ? " spin" : spin === "settle" ? " settle" : "") + (won ? " won" : "")}>
        {layout.letters.map((ch, i) => (
          <Tile key={`${layout.base[i]}`} ref={el => { tileRefs.current[i] = el; }}
            letter={ch} row={layout.cells[i][0]} col={layout.cells[i][1]}
            state={stateOf(i)} dead={live ? !live.has(i) : false}
            starts={hints?.starts?.[i]}
            uses={hints?.uses?.[i]}
            their={theirs && theirPath?.includes(i) ? { n: theirs.n, at: theirPath.indexOf(i) } : undefined} />
        ))}
      </div>
      {theirs && theirPath && <TheirWord key={theirs.n} find={theirs} path={theirPath} tileRefs={tileRefs} />}
    </div>
  );
}

/** Someone else's find: the line through its letters, and over it who found what. */
function TheirWord({ find, path, tileRefs }: { find: TheirFind; path: number[]; tileRefs: Props["tileRefs"] }) {
  const tagRef = useRef<HTMLSpanElement>(null);
  const [line, setLine] = useState({ points: "", width: 0 });
  useLayoutEffect(() => {
    const tag = tagRef.current, board = tag?.parentElement;
    if (!tag || !board) return;
    const place = () => {
      // offsets, not rects: a tile mid-animation still counts where it belongs
      const at = path.flatMap(i => {
        const t = tileRefs.current[i];
        return t ? [{ x: t.offsetLeft + t.offsetWidth / 2, y: t.offsetTop + t.offsetHeight / 2, top: t.offsetTop }] : [];
      });
      if (!at.length) return;
      setLine({ points: at.map(p => `${p.x},${p.y}`).join(" "), width: board.clientWidth / 16 });
      const xs = at.map(p => p.x), half = tag.offsetWidth / 2;
      const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
      tag.style.left = `${Math.max(half, Math.min(middle, board.clientWidth - half))}px`;
      tag.style.top = `${Math.min(...at.map(p => p.top))}px`;
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(board);
    return () => ro.disconnect();
  }, [path, tileRefs]);
  const time = { "--n": path.length - 1 } as CSSProperties;
  // (the strip above says it to screen readers)
  return <>
    <svg className="trace their" aria-hidden="true" style={time}>
      <polyline points={line.points} strokeWidth={line.width} pathLength={1} />
    </svg>
    <span ref={tagRef} className="theirtag" aria-hidden="true" style={time}>
      <span><Avatar name={find.name} hue={find.hue} size="xs" /><bdi>{find.name}</bdi><b>{find.w}</b></span>
    </span>
  </>;
}

/** Size variables for the board's container: the shape's bounding box. */
export const boardVars = (layout: Layout) => ({
  "--rows": layout.rows,
  "--cols": layout.cols,
  "--maxd": Math.max(layout.rows, layout.cols),
}) as CSSProperties;
