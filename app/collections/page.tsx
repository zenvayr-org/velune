import type { Metadata } from "next";
import CatalogPage from "@/components/catalog/CatalogPage";

export const metadata: Metadata = { title: "Collections — VÉLUNE", description: "All VÉLUNE collections — tailoring, eveningwear, accessories and footwear with full filters." };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") params.set(key, value);
    else if (value?.length) params.set(key, value.join(","));
  }
  const initialQuery = params.toString();
  return (
    <CatalogPage
        initialQuery={initialQuery}
        eyebrow="Collections"
        title="Every collection,"
        italic="one runway."
        intro="Thirty-six pieces across The Tailoring Edit, Evening Tailoring, The Burgundy Edit and Runway Icons. Filter by category, colour, size, fabric and occasion."
        base={{}}
        showCollections
    />
  );
}
