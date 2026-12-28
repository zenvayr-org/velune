import type { Metadata } from "next";
import { Suspense } from "react";
import Atelier from "@/components/atelier/Atelier";
import { RUNWAY_HERO } from "@/lib/assets";

export const metadata: Metadata = {
  title: "AI Atelier — Virtual Fitting Room — VÉLUNE",
  description:
    "Try preset Scarlet, Midnight and Plum colourways in the VÉLUNE Virtual Fitting Room and shop the complete $520 look. Simulated preview.",
};

export default function AtelierPage() {
  return (
    <>
      <link rel="preload" as="image" href={RUNWAY_HERO} fetchPriority="high" />
      <Suspense fallback={<main className="min-h-svh bg-[#e6d2df]" aria-label="Loading AI Atelier" />}>
        <Atelier />
      </Suspense>
    </>
  );
}
