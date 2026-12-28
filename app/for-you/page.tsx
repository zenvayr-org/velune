import type { Metadata } from "next";
import { RouteShell } from "@/components/RoutePage";
import { ForYouContent } from "@/components/personal/PersonalSections";

export const metadata: Metadata = { title: "For You — VÉLUNE" };

export default function ForYouPage() {
  return (
    <RouteShell eyebrow="Personalized · demo logic" title="Composed" italic="for you."
      intro="Recommendations from your views, wishlist and bag on this device — with the reason shown on every pick."
      stepNote="Step 8: mock recommendation algorithm, persisted locally.">
      <ForYouContent />
    </RouteShell>
  );
}
