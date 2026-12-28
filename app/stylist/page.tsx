import type { Metadata } from "next";
import Link from "next/link";
import StylistChat from "@/components/stylist/StylistChat";
import { RUNWAY_PORTRAIT_RIGHT } from "@/lib/assets";

export const metadata: Metadata = {
  title: "AI Stylist — VÉLUNE",
  description:
    "Tell the VÉLUNE stylist the occasion, colours, size or budget and it composes a look from the collection. Simulated demo.",
};

export default function StylistPage() {
  return (
    <main className="overflow-x-clip">
      <link rel="preload" as="image" href={RUNWAY_PORTRAIT_RIGHT} fetchPriority="high" />
      <section className="mx-auto w-full max-w-[1600px] px-4 pt-32 pb-20 sm:px-6 sm:pt-40 lg:px-10">
        <p className="eyebrow text-ink-muted">AI-powered personal stylist · simulated demo</p>
        <h1 className="display-title mt-4 max-w-3xl text-[52px] sm:text-[76px]">
          Tell it the occasion.{" "}
          <span className="display-italic">It composes the look.</span>
        </h1>
        <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-ink-soft sm:text-base">
          Occasion, budget, colours, size — the stylist matches your brief
          against the collection and builds a complete outfit you can add
          to your bag or save. Rule-based demo today; the same interface
          connects to FastAPI/Gemini in the backend phase.
        </p>

        <div className="mt-12 grid items-stretch gap-6 lg:grid-cols-[1fr_1.15fr]">
          <div className="relative min-h-[380px] overflow-hidden rounded-[1.8rem] bg-[#e6d2df] lg:min-h-full">
            <div
              role="img"
              aria-label="Model in scarlet tailoring on the mirrored runway"
              className="absolute inset-0 bg-cover bg-[center_20%]"
              style={{
                backgroundImage: `url("${RUNWAY_PORTRAIT_RIGHT}")`,
                filter: "saturate(0.72) brightness(1.04)",
              }}
            />
            <span className="glass-soft eyebrow absolute top-5 left-5 rounded-full px-4 py-2">
              Personal stylist
            </span>
            <Link
              href="/atelier"
              className="glass-panel absolute bottom-5 left-5 inline-flex h-11 items-center rounded-full px-6 text-sm font-medium transition hover:bg-white/70"
            >
              Try it in the AI Atelier
            </Link>
          </div>
          <div className="glass-panel rounded-[1.8rem] p-5 sm:p-7">
            <StylistChat />
          </div>
        </div>
      </section>
    </main>
  );
}
