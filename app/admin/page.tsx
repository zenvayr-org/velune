import type { Metadata } from "next";
import AdminDashboard from "@/components/admin/AdminDashboard";
import { RouteShell } from "@/components/RoutePage";
export const metadata: Metadata = { title: "Admin — VÉLUNE", description: "Simulated VÉLUNE admin: analytics, product CRUD, AI product assistant, orders, coupons and store settings. Demo authorization only." };
export default function AdminPage() {
  return <RouteShell eyebrow="Admin · simulated" title="The house" italic="at work."
    intro="Analytics, catalog, orders, coupons and AI tools for the VÉLUNE demo storefront."
    stepNote="Demo authorization — no real login, server or customer data.">
    <AdminDashboard />
  </RouteShell>;
}
