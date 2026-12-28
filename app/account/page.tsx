import type { Metadata } from "next";
import AccountDashboard from "@/components/account/AccountDashboard";
import { RouteShell } from "@/components/RoutePage";
export const metadata: Metadata = { title: "Account — VÉLUNE", description: "Demo sign-in and customer dashboard: orders, tracking, addresses, wishlist, saved AI outfits and preferences. Simulated; no real account." };
export default function AccountPage() {
  return <RouteShell eyebrow="Account · demo" title="Your VÉLUNE" italic="account."
    intro="Orders and tracking, saved addresses, wishlist, saved AI outfits and fashion preferences."
    stepNote="Simulated authentication — passwords are never stored; only name/email stay on this device.">
    <AccountDashboard />
  </RouteShell>;
}
