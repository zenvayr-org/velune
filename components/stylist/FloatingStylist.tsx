"use client";

import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import StylistChat from "@/components/stylist/StylistChat";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Floating AI stylist (luxury redesign): opaque ivory right drawer,
 * 440px desktop / full-screen mobile, fixed header + input (inside
 * StylistChat), launcher hidden while open, Escape closes, focus
 * restored to launcher, background scroll locked.
 */
export default function FloatingStylist() {
  const pathname = usePathname();
  const bagOpen = useVeluneStore((s) => s.bagOpen);
  const quickViewId = useVeluneStore((s) => s.quickViewId);
  const [open, setOpen] = useState(false);
  const [overHero, setOverHero] = useState(pathname === "/");
  useEffect(() => {
    const onScroll = () =>
      setOverHero(pathname === "/" && window.scrollY < window.innerHeight * 0.82);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [pathname]);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const launcher = launcherRef.current;
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      launcher?.focus();
    };
  }, [open ]);

  if (pathname === "/stylist" || bagOpen || quickViewId) return null;

  return (
    <>
      {open && (
        <>
          <button type="button" aria-label="Close stylist" onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 cursor-default bg-ink/35" />
          <section aria-label="AI stylist assistant" role="dialog" aria-modal="true"
            className="fixed inset-y-0 right-0 z-50 box-border flex h-dvh w-[min(460px,100vw)] max-w-[100vw] flex-col overflow-hidden border-l border-[#dadada] bg-white shadow-drawer">
            <header className="flex items-start justify-between gap-4 border-b border-[#dadada] px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4">
              <div>
                <p className="text-[24px] leading-tight">Personal stylist</p>
                <p className="mt-0.5 flex items-center gap-2 text-[12px] tracking-wide text-ink-muted">
                  <span aria-hidden className="size-1.5 rounded-full bg-emerald-700" />
                  Personal shopping assistant
                </p>
              </div>
              <button ref={closeRef} type="button" aria-label="Close stylist assistant"
                onClick={() => setOpen(false)}
                className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[2px] border border-[#dadada] transition duration-200 hover:border-ink">
                <X className="size-5" strokeWidth={1.5} />
              </button>
            </header>
            <div className="min-h-0 w-full min-w-0 flex-1 overflow-hidden">
              <StylistChat compact />
            </div>
          </section>
        </>
      )}
      {!open && !overHero && (
        <button ref={launcherRef} type="button" aria-label="Open AI stylist" aria-expanded={false}
          onClick={() => setOpen(true)}
          className="fixed right-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-40 inline-flex h-[52px] cursor-pointer items-center rounded-[2px] bg-ink px-6 text-sm font-medium tracking-wide text-ivory shadow-lift transition duration-200 hover:bg-crimson sm:right-6">
          AI stylist
        </button>
      )}
    </>
  );
}
