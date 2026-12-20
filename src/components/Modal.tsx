"use client";

import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";

// A native <dialog> modal, per the Modern Web Guidance `dialog` guide:
// opened as a modal with showModal(), named with aria-labelledby on
// its heading, closed with the mx-out animation (220ms by default)
// instead of an instant close. The browser provides the inert page, focus
// containment, top layer, ::backdrop, Esc dismissal and focus return —
// no role="dialog", aria-modal, manual focus trap, inert toggling or
// Esc handler is added. closedby="any" gives light dismiss; Safari
// lacks it, so a backdrop click (target === the dialog) closes too.
// Scroll behind the modal is contained by overscroll-behavior in
// globals.css, never by locking html/body.
//
// Variants: "sheet" (default) is the bottom sheet every screen modal
// uses; "centered" is the compact centered floating box of the old
// app's csel/date-picker modals (v1.0.3 ModalPicker) — m-auto centers
// it in the top layer, and the body cap keeps the box under 85vh.
export default function Modal({
  open,
  onClose,
  title,
  children,
  autofocusClose = true,
  exitMs = 220,
  variant = "sheet",
  bodyClassName,
  scrollResetKey,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  autofocusClose?: boolean;
  // Exit-animation length in ms (default 220, the old mx-out). The
  // order form passes a shorter exit: its close was measured ~330ms
  // under CPU throttling, dominated by this wait.
  exitMs?: number;
  variant?: "sheet" | "centered";
  // Replaces the body's default sizing (max-h + scroll + padding).
  // The picker passes a compact cap so the option list, not the
  // whole sheet, is the scroller.
  bodyClassName?: string;
  // Changing this while open resets the body scroll to the top
  // (the customer profile's tabs switch content in place).
  scrollResetKey?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closingIntent = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Close with the exit animation (exitMs) instead of instantly.
  // `notify` is false when the PARENT closed the modal (the `open`
  // prop flipped): the parent already knows, and notifying it would
  // overwrite whatever newer state it moved to — e.g. the Setting
  // danger zone swaps confirm-1 for confirm-2 in one state change,
  // and the stale notification from modal 1 used to cancel modal 2.
  // User-initiated closes (×, backdrop, Esc) always notify.
  const notifyRef = useRef(true);
  const requestClose = useCallback((notify = true) => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open) return;
    closingIntent.current = true;
    notifyRef.current = notify;
    dialog.classList.add("closing");
    window.setTimeout(() => {
      dialog.classList.remove("closing");
      dialog.close();
      if (notifyRef.current) onCloseRef.current();
    }, exitMs);
  }, [exitMs]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute("closedby", "any");
    if (open && !dialog.open) {
      closingIntent.current = false;
      dialog.showModal();
      // A form always opens at its top field: the body keeps its
      // scroll position between opens, so reset it (v1.4.2).
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    } else if (!open && dialog.open) {
      // The parent closed it (e.g. after a successful save): play
      // the exit animation instead of leaving the dialog open.
      // No notification — the parent already moved on.
      requestClose(false);
    }
  }, [open, requestClose]);

  useEffect(() => {
    if (scrollResetKey === undefined) return;
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [scrollResetKey]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (event: Event) => {
      // Esc: play the exit animation instead of closing instantly.
      event.preventDefault();
      requestClose();
    };
    const onCloseEvent = () => {
      // Browser-closed without going through requestClose (light
      // dismiss via closedby): notify the parent.
      if (!closingIntent.current) onCloseRef.current();
    };
    const onClick = (event: MouseEvent) => {
      // Safari fallback for closedby="any": a click on the dialog
      // itself (outside the sheet) is a backdrop click.
      if (event.target === dialog) requestClose();
    };
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("close", onCloseEvent);
    dialog.addEventListener("click", onClick);
    return () => {
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("close", onCloseEvent);
      dialog.removeEventListener("click", onClick);
    };
  }, [requestClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      // The exit duration drives the CSS animation (globals.css
      // .closing rules read --mx-out-dur), so the sheet and its
      // backdrop fade in the same time as the close timer.
      style={{ "--mx-out-dur": `${exitMs}ms` } as React.CSSProperties}
      className={
        variant === "centered"
          ? "m-auto w-[min(92vw,420px)] rounded-[16px] border-0 bg-cream p-0 text-left shadow-2xl"
          : "modal-sheet mx-auto mb-0 mt-auto w-full max-w-[520px] rounded-t-[20px] border-0 bg-cream p-0 text-left shadow-2xl"
      }
    >
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 pb-2 pt-4">
        <h1 id={titleId} className="font-serif text-lg font-semibold text-maroon-deep">
          {title}
        </h1>
        <button
          type="button"
          aria-label="Tutup"
          autoFocus={autofocusClose}
          onClick={() => requestClose()}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper text-muted transition-colors duration-150 hover:bg-amber-pale hover:text-maroon motion-safe:active:scale-95"
        >
          ✕
        </button>
      </div>
      <div ref={bodyRef} className={bodyClassName ?? "max-h-[calc(88vh-64px)] overflow-y-auto px-4 py-4"}>{children}</div>
    </dialog>
  );
}
