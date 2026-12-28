import type { Metadata } from "next";
import { ProductGrid, RouteShell } from "@/components/RoutePage";
import { mockProducts } from "@/lib/mock-data";

export const metadata: Metadata = { title: "Men — VÉLUNE" };

export default function MenPage() {
  const products = mockProducts.filter(
    (p) => p.gender === "men" || p.gender === "unisex",
  );
  return (
    <RouteShell
      eyebrow="Men"
      title="Midnight"
      italic="tailoring."
      intro="Scarlet and midnight suiting, cut long and worn with intent. Preview the men's edit below."
      stepNote="Full men's catalog with filters arrives in Step 3."
    >
      <ProductGrid products={products} />
    </RouteShell>
  );
}
