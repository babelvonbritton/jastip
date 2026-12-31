"use client";

import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";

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
  headerless = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  autofocusClose?: boolean;
  exitMs?: number;
  variant?: "sheet" | "centered";
  bodyClassName?: string;
  scrollResetKey?: string;
  headerless?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closingIntent = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    } else if (!open && dialog.open) {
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
      event.preventDefault();
      requestClose();
    };
    const onCloseEvent = () => {
      if (!closingIntent.current) onCloseRef.current();
    };
    const onClick = (event: MouseEvent) => {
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
      style={{ "--mx-out-dur": `${exitMs}ms` } as React.CSSProperties}
      className={
        variant === "centered"
          ? "m-auto max-h-[94dvh] w-[min(92vw,420px)] flex-col rounded-[16px] border-0 bg-cream p-0 text-left shadow-2xl open:flex"
          : "modal-sheet mx-auto mb-0 mt-auto max-h-[94dvh] w-full max-w-[520px] flex-col rounded-t-[20px] border-0 bg-cream p-0 text-left shadow-2xl open:flex"
      }
    >
      {headerless ? (
        <h1 id={titleId} className="sr-only">
          {title}
        </h1>
      ) : (
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 pb-2 pt-4">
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
      )}
      <div ref={bodyRef} className={`min-h-0 flex-1 overflow-y-auto ${bodyClassName ?? "px-4 py-4"}`}>{children}</div>
    </dialog>
  );
}
