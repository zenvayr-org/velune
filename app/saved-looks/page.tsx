import type { Metadata } from "next";
import { BackHomeCta, RouteShell, SavedLooksContent } from "@/components/RoutePage";

export const metadata: Metadata = { title: "Saved Looks — VÉLUNE" };

export default function SavedLooksPage() {
  return (
    <RouteShell
      eyebrow="Saved looks"
      title="Your"
      italic="saved edits."
      intro="Colourways from the AI Atelier and outfits composed by the AI stylist, saved on this device."
      stepNote="Saved looks persist on this device. Recommendations and recently viewed arrive in Step 8."
    >
      <SavedLooksContent />
      <BackHomeCta />
    </RouteShell>
  );
}
