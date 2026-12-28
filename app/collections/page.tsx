import type { Metadata } from "next";
import { ProductGrid, RouteShell } from "@/components/RoutePage";
import { mockProducts } from "@/lib/mock-data";

export const metadata: Metadata = { title: "Collections — VÉLUNE" };

export default function CollectionsPage() {
  return (
    <RouteShell
      eyebrow="Collections"
      title="Every collection,"
      italic="one runway."
      intro="The Tailoring Edit, Evening Tailoring, The Burgundy Edit and Runway Icons — preview the pieces below while the full catalog is composed."
      stepNote="Full catalog with filters and 30+ products arrives in Step 3."
    >
      <ProductGrid products={mockProducts} />
    </RouteShell>
  );
}
