import type { Metadata } from "next";
import Atelier from "@/components/atelier/Atelier";

export const metadata: Metadata = {
  title: "AI Atelier — Virtual Fitting Room — VÉLUNE",
  description:
    "Try preset Scarlet, Midnight and Plum colourways in the VÉLUNE Virtual Fitting Room and shop the complete $520 look. Simulated preview.",
};

export default function AtelierPage() {
  return <Atelier />;
}
