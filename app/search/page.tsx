import type { Metadata } from "next";
import { ProductGrid, RouteShell } from "@/components/RoutePage";
import { mockProducts } from "@/lib/mock-data";

export const metadata: Metadata = { title: "Search — VÉLUNE" };

export default function SearchPage() {
  return (
    <RouteShell
      eyebrow="Search"
      title="Find"
      italic="your piece."
      intro="Use the search icon in the navigation to preview matching pieces from the mock catalog, or browse the current edit below."
      stepNote="Natural-language and visual search arrive in Step 7."
    >
      <ProductGrid products={mockProducts.slice(0, 8)} />
    </RouteShell>
  );
}
