import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import AdminDashboard from "@/components/admin/AdminDashboard";
import RealAdmin from "@/components/admin/RealAdmin";
import { RouteShell } from "@/components/RoutePage";

const apiEnabled = process.env.NEXT_PUBLIC_STORE_API_ENABLED === "1";

export const metadata: Metadata = {
  title: "Admin — VÉLUNE",
  description: apiEnabled
    ? "VÉLUNE admin: analytics, catalog, orders, customers and coupons. Administrator sign-in required."
    : "Simulated VÉLUNE admin: analytics, product CRUD, AI product assistant, orders, coupons and store settings. Demo authorization only.",
};

export default async function AdminPage() {
  if (!apiEnabled) {
    return (
      <RouteShell eyebrow="Admin · simulated" title="The house" italic="at work."
        intro="Analytics, catalog, orders, coupons and AI tools for the VÉLUNE demo storefront."
        stepNote="Demo authorization — no real login, server or customer data.">
        <AdminDashboard />
      </RouteShell>
    );
  }
  // Additional Next.js layer; FastAPI enforces the admin role from the
  // database on every admin API request regardless of this page gate.
  const session = await auth();
  const isAdmin = session?.user?.roles?.includes("admin");
  return (
    <RouteShell eyebrow="Admin" title="The house" italic="at work."
      intro="Analytics, catalog, orders, customers and coupons from the store API. Payments remain simulated."
      stepNote="Administrator access — role enforced server-side.">
      {isAdmin ? <RealAdmin /> : (
        <div className="glass-panel mt-12 max-w-xl rounded-[1.8rem] p-8 sm:p-10">
          <h2 className="font-display text-[28px]">
            {session?.user ? "Administrator role required" : "Sign in required"}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            {session?.user
              ? "Your account does not have the admin role. An existing administrator can promote a verified account with the backend promotion CLI."
              : "Sign in with an administrator account to open the admin dashboard."}
          </p>
          <Link href="/account"
            className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">
            Go to account
          </Link>
        </div>
      )}
    </RouteShell>
  );
}
