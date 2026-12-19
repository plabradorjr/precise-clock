'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** Settings and About: in the middle over a blurred clock, like the zone picker (a tall sheet on phones). */
export default function Panel({ open, title, onClose, children }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="sheet panel"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="done" onClick={onClose}>
          Done
        </button>
      </div>
      <div className="panel-body">{children}</div>
    </dialog>
  );
}
