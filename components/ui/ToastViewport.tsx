"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, X } from "lucide-react";
import { useEffect } from "react";
import { useVeluneStore, type Toast } from "@/store/useVeluneStore";

function ToastCard({ toast }: { toast: Toast }) {
  const dismiss = useVeluneStore((s) => s.dismissToast);

  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), 4000);
    return () => clearTimeout(timer);
  }, [toast.id, dismiss]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.98 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="glass-panel pointer-events-auto flex items-start gap-3 rounded-[4px] px-4 py-3"
      role="status"
    >
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-ink text-ivory">
        <Check className="size-3.5" strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{toast.title}</span>
        {toast.message && (
          <span className="block truncate text-[13px] text-ink-muted">
            {toast.message}
          </span>
        )}
      </span>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => dismiss(toast.id)}
        className="cursor-pointer rounded-[3px] p-1 transition hover:bg-blush-100"
      >
        <X className="size-4" strokeWidth={1.6} />
      </button>
    </motion.div>
  );
}

export default function ToastViewport() {
  const toasts = useVeluneStore((s) => s.toasts);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-24 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2"
    >
      <AnimatePresence>
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} />
        ))}
      </AnimatePresence>
    </div>
  );
}
