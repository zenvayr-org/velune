import type { Metadata } from "next";
import { BackHomeCta, RouteShell, SavedLooksContent } from "@/components/RoutePage";

export const metadata: Metadata = { title: "Saved Looks — VÉLUNE", description: "Your saved VÉLUNE looks and AI outfits, stored on this device." };

export default function SavedLooksPage() {
  return (
    <RouteShell
      eyebrow="Saved looks"
      title="Your"
      italic="saved edits."
      intro="Colourways from the AI Atelier and outfits composed by the AI stylist, saved on this device."
      stepNote="Saved looks persist on this device; reopen a colourway in the Atelier or add the outfit to your bag."
    >
      <SavedLooksContent />
      <BackHomeCta />
    </RouteShell>
  );
}
