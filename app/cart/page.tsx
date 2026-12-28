import type { Metadata } from "next";
import { RouteShell } from "@/components/RoutePage";
import { CartContent } from "@/components/cart/CartCheckout";

export const metadata: Metadata = { title: "Your Bag — VÉLUNE", description: "Your VÉLUNE bag — review pieces, demo discount codes and delivery. Simulated totals." };

export default function CartPage() {
  return (
    <RouteShell eyebrow="Your bag" title="Almost" italic="yours."
      intro="Review sizes and colours, try a demo discount code, and choose delivery. Totals are simulated."
      stepNote="Cart demonstration — no real payment is taken.">
      <CartContent />
    </RouteShell>
  );
}
