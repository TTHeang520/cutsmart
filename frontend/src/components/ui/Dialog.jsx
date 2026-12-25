import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import "./ui.css";

export default function Dialog({ open, title, onClose, children, initialFocusRef }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const previous = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    const focusable = () => [...dialog.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')]
      .filter((element) => !element.disabled && element.tabIndex >= 0 && element.getClientRects().length);
    const initial = initialFocusRef?.current;
    (initial && dialog.contains(initial) ? initial : focusable()[0] || dialog).focus();
    const cancel = (event) => { event.preventDefault(); closeRef.current(); };
    const keydown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) { event.preventDefault(); dialog.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
        event.preventDefault(); first.focus();
      }
    };
    dialog.addEventListener("cancel", cancel);
    dialog.addEventListener("keydown", keydown);
    return () => {
      dialog.removeEventListener("cancel", cancel);
      dialog.removeEventListener("keydown", keydown);
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [open, initialFocusRef]);
  if (!open) return null;
  return createPortal(
    <dialog ref={dialogRef} className="cs-dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      <div className="cs-dialog-heading"><h2 id={titleId}>{title}</h2>
        <button type="button" className="cs-icon-button" onClick={onClose} aria-label="Close dialog"><X size={20} aria-hidden="true" /></button>
      </div>
      {children}
    </dialog>, document.body
  );
}
