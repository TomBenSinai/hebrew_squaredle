import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { MoonIcon, PersonIcon, Pill } from "../components";
import type { User } from "../api/types";
import { useTheme } from "../lib/theme";
import { Avatar } from "./Avatar";
import "./SideMenu.css";

interface Props {
  /** undefined: login is off, so no account row */
  account?: { user: User | null; onOpen: () => void };
  onHelp: () => void;
}

/**
 * The header's buttons folded into one, for a header too narrow to hold them
 * (Masthead.css decides when). Opens a drawer from the buttons' side of the
 * screen: the account, how to play, and light/dark.
 */
export function MenuPill({ account, onHelp }: Props) {
  const [open, setOpen] = useState(false);
  const pick = (go: () => void) => () => { setOpen(false); go(); };
  return (
    <>
      <Pill className="round menupill" aria-label="תפריט" title="תפריט" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen(true)}>
        <MenuIcon />
      </Pill>
      {createPortal(
        <SideMenu open={open} onClose={() => setOpen(false)}
          account={account && { user: account.user, onOpen: pick(account.onOpen) }} onHelp={pick(onHelp)} />,
        document.body)}
    </>
  );
}

function SideMenu({ open, onClose, account, onHelp }: Props & { open: boolean; onClose: () => void }) {
  const [theme, toggleTheme] = useTheme();
  const first = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => first.current?.focus({ preventScroll: true }), 60);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      // an item that opened a modal has moved focus there already
      if (document.activeElement === document.body || document.activeElement?.closest(".sidemenu")) {
        opener?.focus?.({ preventScroll: true });
      }
    };
  }, [open]);

  const user = account?.user;
  let i = 0;
  const step = () => ({ "--i": i++ } as CSSProperties);
  return (
    <div className={"sidemenu" + (open ? " open" : "")} role="dialog" aria-modal="true" aria-label="תפריט"
      inert={!open}>
      <div className="sidescrim" onClick={onClose} />
      <nav className="sidepanel">
        <div className="sidetop">
          <span className="sidetitle">תפריט</span>
          <button className="closebtn" type="button" aria-label="סגירה" onClick={onClose}>✕</button>
        </div>

        {account && (
          <button ref={first} type="button" className="sideacct" style={step()} onClick={account.onOpen}>
            {user
              ? <Avatar name={user.nickname || user.name || user.email || "?"} picture={user.picture} size="lg" />
              : <span className="sideface"><PersonIcon /></span>}
            <span className="sidetext">
              <b>{user ? <bdi>{user.nickname || user.name || user.email}</bdi> : "התחברות"}</b>
              <small>{user ? "החשבון שלי" : "שמירת ההתקדמות בכל המכשירים"}</small>
            </span>
            <Chevron />
          </button>
        )}

        <ul className="sidelist">
          <li style={step()}>
            <button ref={account ? undefined : first} type="button" className="sideitem" onClick={onHelp}>
              <span className="sideicon q" aria-hidden="true">?</span>
              <span className="sidetext"><b>איך משחקים</b></span>
              <Chevron />
            </button>
          </li>
          <li style={step()}>
            <button type="button" className="sideitem" role="switch" aria-checked={theme === "dark"} onClick={toggleTheme}>
              <span className="sideicon" aria-hidden="true"><MoonIcon /></span>
              <span className="sidetext"><b>מצב כהה</b></span>
              <span className="sideswitch" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}

/** Three lines, the middle one shorter: the menu. */
function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M4.5 7h15M10.5 12h9M4.5 17h15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Points onward: in Hebrew, to the left. */
function Chevron() {
  return (
    <svg className="sidechev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M14.5 6.5 9 12l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
