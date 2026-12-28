import type { Metadata } from "next";
import { ProductGrid, RouteShell } from "@/components/RoutePage";
import { mockProducts } from "@/lib/mock-data";

export const metadata: Metadata = { title: "Women — VÉLUNE" };

export default function WomenPage() {
  const products = mockProducts.filter(
    (p) => p.gender === "women" || p.gender === "unisex",
  );
  return (
    <RouteShell
      eyebrow="Women"
      title="Sculpted,"
      italic="scarlet, certain."
      intro="The signature suit, fluid trousers and evening pieces from the runway series. Preview the women's edit below."
      stepNote="Full women's catalog with filters arrives in Step 3."
    >
      <ProductGrid products={products} />
    </RouteShell>
  );
}
