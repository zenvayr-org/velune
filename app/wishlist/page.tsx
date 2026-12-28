import type { Metadata } from "next";
import { RouteShell } from "@/components/RoutePage";
import { WishlistContent } from "@/components/personal/PersonalSections";

export const metadata: Metadata = { title: "Wishlist — VÉLUNE" };

export default function WishlistPage() {
  return (
    <RouteShell eyebrow="Wishlist" title="Pieces you" italic="saved."
      intro="Your wishlist lives on this device. Move a piece to your bag in the colour and size you choose."
      stepNote="Step 8: wishlist, saved looks and recommendations persist locally.">
      <WishlistContent />
    </RouteShell>
  );
}
