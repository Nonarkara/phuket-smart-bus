/**
 * One thing at a time, over the page: the list of stops, how to pay, the street
 * map. The browser's own dialog keeps the page behind it out of reach, closes
 * with Escape and gives focus back to the button that opened it.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

export function Sheet({ title, close, onClose, children, bleed }: { title: string; close: string; onClose: () => void; children: ReactNode; /** The street map fills the sheet edge to edge. */ bleed?: boolean }) {
  // Read before anything inside the sheet can take the focus.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const el = useRef<HTMLDialogElement>(null);
  const done = useRef(onClose);
  done.current = onClose;
  useEffect(() => {
    const dialog = el.current!;
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
    document.documentElement.classList.add("pa-sheet-open");
    return () => {
      document.documentElement.classList.remove("pa-sheet-open");
      opener?.focus();
    };
  }, [opener]);
  return (
    <dialog ref={el} className={`pa-sheet${bleed ? " is-bleed" : ""}`} aria-label={title} onCancel={(e) => { e.preventDefault(); done.current(); }}>
      <div className="pa-sheet__top">
        <h2>{title}</h2>
        <button type="button" className="pa-button" onClick={onClose}>{close}</button>
      </div>
      <div className="pa-sheet__body">{children}</div>
    </dialog>
  );
}
