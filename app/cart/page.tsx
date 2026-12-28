import type { Metadata } from "next";
import { RouteShell } from "@/components/RoutePage";
import { CartContent } from "@/components/cart/CartCheckout";

export const metadata: Metadata = { title: "Your Bag — VÉLUNE" };

export default function CartPage() {
  return (
    <RouteShell eyebrow="Your bag" title="Almost" italic="yours."
      intro="Review sizes and colours, try a demo discount code, and choose delivery. Totals are simulated."
      stepNote="Step 9: cart and checkout demonstration — no real payment.">
      <CartContent />
    </RouteShell>
  );
}
