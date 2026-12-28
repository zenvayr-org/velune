import type { Metadata } from "next";
import CatalogPage from "@/components/catalog/CatalogPage";

export const metadata: Metadata = { title: "Men — VÉLUNE" };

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
        key={initialQuery}
        initialQuery={initialQuery}
        eyebrow="Men"
        title="Midnight"
        italic="tailoring."
        intro="Scarlet, midnight and burgundy suiting for men, plus unisex essentials. Filter the edit below."
        base={{ gender: "men" }}
    />
  );
}
