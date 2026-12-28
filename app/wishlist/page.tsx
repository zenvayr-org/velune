import type { Metadata } from "next";
import { RouteShell } from "@/components/RoutePage";
import { WishlistContent } from "@/components/personal/PersonalSections";

export const metadata: Metadata = { title: "Wishlist — VÉLUNE", description: "Your VÉLUNE wishlist, saved on this device." };

export default function WishlistPage() {
  return (
    <RouteShell eyebrow="Wishlist" title="Pieces you" italic="saved."
      intro="Your wishlist lives on this device. Move a piece to your bag in the colour and size you choose."
      stepNote="Wishlist and recommendations persist on this device.">
      <WishlistContent />
    </RouteShell>
  );
}
