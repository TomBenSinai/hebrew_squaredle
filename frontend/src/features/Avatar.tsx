import { useState, type CSSProperties } from "react";
import "./Avatar.css";

/**
 * A player's face: their Google photo, or the first letter of their name when
 * there's none (or it won't load: Google's links can go stale). The photo is
 * loaded without a referrer, so Google isn't told which page shows it. A letter
 * sits on a colour picked from the name, so each player keeps their own.
 */
export function Avatar({ name, picture, size = "sm", hue }:
  { name: string; picture?: string | null; size?: "xs" | "sm" | "lg" | "fill";
    /** instead of the name's own colour: on a shared board each player has a different one */
    hue?: number }) {
  const [broken, setBroken] = useState<string | null>(null);
  const initial = [...name.trim()][0]?.toUpperCase() ?? "?";
  return (
    <span className={`avatar ${size}`} aria-hidden="true" style={{ "--hue": hue ?? hueFor(name) } as CSSProperties}>
      {picture && broken !== picture
        ? <img src={picture} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
            onError={() => setBroken(picture)} />
        : initial}
    </span>
  );
}

// spread around the wheel, skipping the muddy yellow-greens
const HUES = [20, 50, 140, 195, 240, 275, 310, 350];

function hueFor(name: string): number {
  let h = 0;
  for (const ch of name.trim()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return HUES[h % HUES.length];
}
