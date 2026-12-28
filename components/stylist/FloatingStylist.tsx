"use client";

import { Sparkles, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import StylistChat from "@/components/stylist/StylistChat";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Floating AI stylist assistant (Step 6), site-wide except on /stylist
 * itself. Closes on Escape and hides while the bag drawer is open so
 * the two panels never overlap.
 */
export default function FloatingStylist() {
  const pathname = usePathname();
  const bagOpen = useVeluneStore((s) => s.bagOpen);
  const quickViewId = useVeluneStore((s) => s.quickViewId);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (pathname === "/stylist" || bagOpen || quickViewId) return null;

  return (
    <>
      {open && (
        <section
          aria-label="AI stylist assistant"
          className="glass-panel fixed right-4 bottom-24 z-40 flex h-[min(620px,calc(100svh-8rem))] w-[min(410px,calc(100vw-2rem))] flex-col rounded-[1.8rem] p-5 sm:right-6"
        >
          <div className="flex items-center justify-between pb-2">
            <p className="font-display text-[24px]">Your stylist</p>
            <button
              type="button"
              aria-label="Close stylist assistant"
              onClick={() => setOpen(false)}
              className="grid size-9 cursor-pointer place-items-center rounded-full transition hover:bg-white/70"
            >
              <X className="size-5" strokeWidth={1.5} />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <StylistChat compact />
          </div>
        </section>
      )}
      <button
        type="button"
        aria-label={open ? "Close AI stylist" : "Open AI stylist"}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="fixed right-4 bottom-5 z-40 inline-flex h-[52px] cursor-pointer items-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-ivory shadow-lift transition hover:bg-crimson sm:right-6"
      >
        <Sparkles className="size-5" strokeWidth={1.6} />
        AI stylist
      </button>
    </>
  );
}
