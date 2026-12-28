import type { Metadata } from "next";
import { RouteShell } from "@/components/RoutePage";
import { CheckoutContent } from "@/components/cart/CartCheckout";

export const metadata: Metadata = { title: "Checkout — VÉLUNE", description: "Simulated VÉLUNE checkout with Easypaisa, JazzCash, COD and card demonstration. No real payment." };

export default function CheckoutPage() {
  return (
    <RouteShell eyebrow="Checkout · simulated" title="Complete" italic="your order."
      intro="Easypaisa, JazzCash, cash on delivery and card demonstration — clearly simulated, with no real credentials collected."
      stepNote="Demo checkout — nothing is charged or shipped.">
      <CheckoutContent />
    </RouteShell>
  );
}
