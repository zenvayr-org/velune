import type { Metadata } from "next";
import StylistWorkspace from "@/components/stylist/StylistWorkspace";
import { CAMPAIGN_STYLIST } from "@/lib/assets";

export const metadata: Metadata = {
  title: "Personal Stylist — VÉLUNE",
  description:
    "Tell the VÉLUNE stylist the occasion, colours, size or budget and it composes a look from the collection.",
};

export default function StylistPage() {
  return (
    <>
      <link rel="preload" as="image" href={CAMPAIGN_STYLIST} fetchPriority="high" />
      <StylistWorkspace />
    </>
  );
}
