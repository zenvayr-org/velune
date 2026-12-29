"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * Accessible dialog base (native <dialog>): Escape closes, focus moves to
 * the close button on open and is restored to the trigger on close,
 * backdrop click closes, body scroll locks while open.
 */
function BaseDialog({
  open,
  title,
  onClose,
  variant,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  variant: "drawer" | "modal";
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<Element | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      triggerRef.current = document.activeElement;
      dialog.showModal();
      dialog.scrollTop = 0;
      document.body.style.overflow = "hidden";
      closeRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
      document.body.style.overflow = "";
      const trigger = triggerRef.current;
      if (trigger instanceof HTMLElement && document.contains(trigger)) {
        trigger.focus();
      }
      triggerRef.current = null;
    }
  }, [open]);

  useEffect(
    () => () => {
      document.body.style.overflow = "";
    },
    [],
  );

  const shell =
    variant === "drawer"
      ? "m-0 ml-auto h-dvh max-h-dvh w-[min(440px,100vw)] max-w-[100vw] rounded-none border-l border-line shadow-drawer"
      : "m-auto w-[min(560px,calc(100%-2rem))] rounded-none shadow-lift";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="velune-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className={`${shell} border-0 bg-white p-0 text-ink backdrop:bg-ink/40`}
    >
      <div className="flex items-center justify-between gap-4 px-6 pt-6 pb-2">
        <h2 id="velune-dialog-title" className="text-[22px] font-normal leading-none">
          {title}
        </h2>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="grid size-10 shrink-0 cursor-pointer place-items-center border border-line transition hover:border-ink"
        >
          <X className="size-5" strokeWidth={1.5} />
        </button>
      </div>
      <div className="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto px-6 pt-2 pb-[max(1.75rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  );
}

export function Drawer(props: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return <BaseDialog variant="drawer" {...props} />;
}

export function Modal(props: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return <BaseDialog variant="modal" {...props} />;
}
