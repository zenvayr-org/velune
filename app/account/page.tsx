import type { Metadata } from "next";
import { GOOGLE_ENABLED } from "@/auth";
import AccountDashboard from "@/components/account/AccountDashboard";
import { RouteShell } from "@/components/RoutePage";

const apiEnabled = process.env.NEXT_PUBLIC_STORE_API_ENABLED === "1";

export const metadata: Metadata = {
  title: "Account — VÉLUNE",
  description: apiEnabled
    ? "Sign in to your VÉLUNE account: orders, tracking, addresses, wishlist, saved outfits and preferences."
    : "Demo sign-in and customer dashboard: orders, tracking, addresses, wishlist, saved AI outfits and preferences. Simulated; no real account.",
};

export default function AccountPage() {
  return (
    <RouteShell
      eyebrow={apiEnabled ? "Account" : "Account · demo"}
      title="Your VÉLUNE" italic="account."
      intro="Orders and tracking, saved addresses, wishlist, saved AI outfits and fashion preferences."
      stepNote={apiEnabled
        ? "Real development account — Auth.js session, FastAPI account data."
        : "Simulated authentication — passwords are never stored; only name/email stay on this device."}>
      <AccountDashboard googleEnabled={GOOGLE_ENABLED} />
    </RouteShell>
  );
}
