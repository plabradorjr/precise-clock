'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';

interface Props {
  onSettings: () => void;
  onAbout: () => void;
}

/** The key with three bars at the top right, and the small menu it opens: Settings and About. */
export default function Menu({ onSettings, onAbout }: Props) {
  const [open, setOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const keyRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      keyRef.current?.focus();
    };
    // A shortcut can open a dialog over the menu, which takes the focus with it.
    const onFocus = (e: FocusEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
    };
  }, [open]);

  const choose = (show: () => void) => {
    setOpen(false);
    // Closing the dialog gives the focus back to where it was; the item itself will be hidden.
    keyRef.current?.focus();
    show();
  };

  return (
    <nav ref={navRef} className="corner" aria-label="Settings and information">
      {/* Takes the tap that closes the menu, which would otherwise also change the clock's color. */}
      {open && <div className="menu-backdrop" onClick={() => setOpen(false)} />}
      <button
        ref={keyRef}
        type="button"
        className="corner-button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label="Menu"
        title="Menu"
      >
        <span className="key">
          <svg viewBox="0 0 16 12" aria-hidden>
            <path d="M0 1.5h16M0 6h16M0 10.5h16" />
          </svg>
        </span>
      </button>
      {/* Always in the page, for search engines to follow the link. */}
      <ul id={menuId} className="menu" hidden={!open}>
        <li>
          <button type="button" onClick={() => choose(onSettings)} aria-haspopup="dialog" title="Settings (I)">
            Settings
          </button>
        </li>
        <li>
          <Link
            href="/about"
            prefetch={false}
            onClick={(e) => {
              // Open in place so the clock keeps running, unless a new tab was asked for.
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              choose(onAbout);
            }}
            aria-haspopup="dialog"
            title="About this clock and its accuracy (?)"
          >
            About
          </Link>
        </li>
      </ul>
    </nav>
  );
}
