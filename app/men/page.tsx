import type { Metadata } from "next";
import CatalogPage from "@/components/catalog/CatalogPage";

export const metadata: Metadata = { title: "Men — VÉLUNE", description: "VÉLUNE menswear — tailoring and evening pieces with garment-detail imagery." };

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
        eyebrow="Men"
        title="Midnight"
        italic="tailoring."
        intro="Scarlet, midnight and burgundy suiting for men, plus unisex essentials. Garment-detail imagery until dedicated menswear photography arrives. Filter the edit below."
        base={{ gender: "men" }}
    />
  );
}
