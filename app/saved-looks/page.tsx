import type { Metadata } from "next";
import { BackHomeCta, RouteShell, SavedLooksContent } from "@/components/RoutePage";

export const metadata: Metadata = { title: "Saved Looks — VÉLUNE" };

export default function SavedLooksPage() {
  return (
    <RouteShell
      eyebrow="Saved looks"
      title="Your"
      italic="saved edits."
      intro="Save a colourway here or from Shop the Look on the homepage. Saved looks live in this demo session for now."
      stepNote="Persistent wishlist and saved outfits arrive in Step 8."
    >
      <SavedLooksContent />
      <BackHomeCta />
    </RouteShell>
  );
}
