import type { Metadata } from "next";
import { RouteShell } from "@/components/RoutePage";
import { ForYouContent } from "@/components/personal/PersonalSections";

export const metadata: Metadata = { title: "For You — VÉLUNE", description: "Personalized VÉLUNE recommendations from your views, wishlist and bag on this device." };

export default function ForYouPage() {
  return (
    <RouteShell eyebrow="Personalized · demo logic" title="Composed" italic="for you."
      intro="Recommendations from your views, wishlist and bag on this device — with the reason shown on every pick."
      stepNote="Demo recommendation logic, persisted on this device.">
      <ForYouContent />
    </RouteShell>
  );
}
