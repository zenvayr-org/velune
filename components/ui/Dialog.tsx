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
      ? "m-0 ml-auto h-full max-h-full w-[min(425px,100%)] max-w-full rounded-none shadow-drawer"
      : "m-auto w-[min(560px,calc(100%-2rem))] rounded-[1.6rem] shadow-lift";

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
      className={`${shell} border-0 bg-ivory p-0 text-ink backdrop:bg-ink/30 backdrop:backdrop-blur-sm`}
    >
      <div className="flex items-center justify-between gap-4 px-6 pt-6 pb-2">
        <h2 id="velune-dialog-title" className="font-display text-[34px] leading-none">
          {title}
        </h2>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="grid size-10 cursor-pointer place-items-center rounded-full transition hover:bg-blush-100"
        >
          <X className="size-5" strokeWidth={1.5} />
        </button>
      </div>
      <div className="px-6 pt-2 pb-7">{children}</div>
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
