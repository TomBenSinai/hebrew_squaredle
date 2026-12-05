import { useEffect } from "react";
import type { Skin } from "../api/types";

/**
 * Puts the board's skin on the page as <html data-skin>, which styles/skins.css
 * reads, and takes it off again for a board without one (another day in the archive).
 */
export function useSkin(skin: Skin | null | undefined) {
  const name = skin?.name;
  useEffect(() => {
    const root = document.documentElement;
    if (!name) return;
    root.dataset.skin = name;
    return () => { delete root.dataset.skin; };
  }, [name]);
}
