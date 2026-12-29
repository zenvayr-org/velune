"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useState } from "react";
import StylistChat from "@/components/stylist/StylistChat";
import { CAMPAIGN_STYLIST, CAMPAIGN_SUMMER, CAMPAIGN_WINTER } from "@/lib/assets";

/**
 * Full-page AI Stylist workspace (Prompt 05 / Image 4): left editorial
 * visual preview, right fully opaque white styling workspace. The
 * preview shows actual campaign looks (never presented as a generated
 * result); conversation logic lives untouched in StylistChat.
 */
const LOOKS = [
  { src: CAMPAIGN_STYLIST, label: "Scarlet tailoring look", position: "center 18%" },
  { src: CAMPAIGN_WINTER, label: "Winter 26 campaign look", position: "center 22%" },
  { src: CAMPAIGN_SUMMER, label: "Summer tailoring look", position: "center 20%" },
];

export default function StylistWorkspace() {
  const [index, setIndex] = useState(0);
  const look = LOOKS[index];
  const step = (delta: number) =>
    setIndex((i) => (i + delta + LOOKS.length) % LOOKS.length);

  return (
    <main className="overflow-x-clip bg-white pt-[68px]">
      <section className="grid lg:h-[calc(100svh-68px)] lg:grid-cols-[58%_42%]">
        {/* Left visual preview */}
        <div className="relative min-h-[52svh] overflow-hidden bg-product lg:min-h-0">
          <div
            role="img"
            aria-label={look.label}
            className="absolute inset-0 bg-cover transition-opacity duration-300"
            style={{
              backgroundImage: `url("${look.src}")`,
              backgroundPosition: look.position,
            }}
          />
          <div className="absolute bottom-6 left-6 flex items-center gap-4 text-white sm:left-10">
            <span className="text-sm">
              Look {String(index + 1).padStart(2, "0")} /{" "}
              {String(LOOKS.length).padStart(2, "0")}
            </span>
            <button
              type="button"
              aria-label="Previous look"
              onClick={() => step(-1)}
              className="cursor-pointer p-1 transition duration-150 hover:opacity-70"
            >
              <ArrowLeft className="size-5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              aria-label="Next look"
              onClick={() => step(1)}
              className="cursor-pointer p-1 transition duration-150 hover:opacity-70"
            >
              <ArrowRight className="size-5" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Right styling workspace — fully opaque white */}
        <div className="flex min-h-0 min-w-0 flex-col bg-white lg:h-full">
          <header className="flex shrink-0 items-baseline justify-between gap-4 px-6 pt-6 sm:px-8">
            <h1 className="text-[30px] font-normal tracking-[-0.01em] sm:text-[34px]">
              Personal stylist
            </h1>
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new Event("velune:stylist-start-over"))
              }
              className="shrink-0 cursor-pointer text-sm underline underline-offset-4 transition duration-150 hover:text-crimson"
            >
              Start over
            </button>
          </header>
          <div className="mx-6 mt-4 shrink-0 border-b border-ink sm:mx-8" />
          <div className="min-h-[70svh] min-w-0 flex-1 lg:min-h-0">
            <StylistChat />
          </div>
        </div>
      </section>
    </main>
  );
}
