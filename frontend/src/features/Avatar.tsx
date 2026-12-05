import { useState } from "react";
import "./Avatar.css";

/**
 * A player's face: their Google photo, or the first letter of their name when
 * there's none (or it won't load: Google's links can go stale). The photo is
 * loaded without a referrer, so Google isn't told which page shows it.
 */
export function Avatar({ name, picture, size = "sm" }:
  { name: string; picture?: string | null; size?: "sm" | "lg" }) {
  const [broken, setBroken] = useState<string | null>(null);
  const initial = [...name.trim()][0]?.toUpperCase() ?? "?";
  return (
    <span className={`avatar ${size}`} aria-hidden="true">
      {picture && broken !== picture
        ? <img src={picture} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
            onError={() => setBroken(picture)} />
        : initial}
    </span>
  );
}
